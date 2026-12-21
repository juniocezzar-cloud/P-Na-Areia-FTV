import { registerSW } from "virtual:pwa-register";
import { Game } from "./core/Game";
import { detectQuality, loadQualityChoice, resolveQuality, saveQualityChoice } from "./core/Quality";
import { isTouchDevice } from "./input/TouchInput";
import { StartScreen, type StartOptions } from "./ui/StartScreen";
import { isIOS, isStandalone, preventBrowserZoom } from "./ui/MobileFixes";
import { GameOverScreen, LoadingOverlay, PauseScreen, RotateOverlay, enterFullscreenLandscape } from "./ui/Overlays";

registerSW({ immediate: true });
preventBrowserZoom();

const QUALITY_LABEL = { baixa: "baixa", media: "média", alta: "alta" } as const;

async function boot(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const ui = document.getElementById("ui") as HTMLDivElement;
  const loading = new LoadingOverlay(ui);
  const qualityChoice = loadQualityChoice();
  const quality = resolveQuality(qualityChoice);

  const game = new Game(canvas, ui, quality);
  try {
    await game.init();
  } catch (err) {
    console.error(err);
    loading.error("Não foi possível iniciar o 3D neste navegador. Atualize o navegador e tente de novo.");
    return;
  }
  loading.hide();

  const saved = JSON.parse(localStorage.getItem("pna.options") ?? "{}") as Partial<StartOptions>;
  const initial: StartOptions = {
    target: saved.target ?? 18,
    difficulty: saved.difficulty ?? "normal",
    quality: qualityChoice,
  };

  const start = (o: StartOptions) => {
    localStorage.setItem("pna.options", JSON.stringify({ target: o.target, difficulty: o.difficulty }));
    if (o.quality !== qualityChoice) {
      // Trocar a qualidade recria o motor gráfico: mais simples recarregar a página.
      saveQualityChoice(o.quality);
      sessionStorage.setItem("pna.autostart", "1");
      location.reload();
      return;
    }
    if (isTouchDevice()) void enterFullscreenLandscape();
    startScreen.show(false);
    gameOver.hide();
    game.start({ target: o.target, difficulty: o.difficulty });
    lastOptions = o;
  };

  let lastOptions = initial;
  const startScreen = new StartScreen(ui, initial, QUALITY_LABEL[detectQuality()], start,
    isIOS() && !isStandalone());
  const gameOver = new GameOverScreen(ui, () => start(lastOptions), () => { gameOver.hide(); startScreen.show(true); });
  const rotate = new RotateOverlay(ui, isTouchDevice());

  game.paused = () => rotate.visible || document.hidden;
  game.onGameOver = (won, score) => gameOver.show(won, score);
  const pause = new PauseScreen(ui, () => game.setPaused(false), () => { pause.show(false); game.stop(); startScreen.show(true); });
  game.onPauseChange = (on) => pause.show(on);
  game.onMenu = () => { game.stop(); startScreen.show(true); };

  if (sessionStorage.getItem("pna.autostart")) {
    sessionStorage.removeItem("pna.autostart");
    start(initial);
  }

  // Atalhos para testes automáticos/depuração no console.
  (window as unknown as { __game: Game }).__game = game;
}

void boot();
