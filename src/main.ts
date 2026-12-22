import { registerSW } from "virtual:pwa-register";
import { Game } from "./core/Game";
import { detectQuality, loadQualityChoice, resolveQuality, saveQualityChoice } from "./core/Quality";
import { BUTTON_SCALE, loadSettings, loadTimeOfDay, saveSettings, saveTimeOfDay } from "./config/settings";
import { isTouchDevice } from "./input/TouchInput";
import { SoundSystem } from "./audio/Sound";
import { MainMenu, OptionsScreen, type OptionsResult } from "./ui/MainMenu";
import { isIOS, isStandalone, preventBrowserZoom } from "./ui/MobileFixes";
import { GameOverScreen, LoadingOverlay, PauseScreen, RotateOverlay, enterFullscreenLandscape } from "./ui/Overlays";

registerSW({ immediate: true });
preventBrowserZoom();

const QUALITY_LABEL = { baixa: "leve", media: "médio", alta: "alto" } as const;

async function boot(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const ui = document.getElementById("ui") as HTMLDivElement;
  const loading = new LoadingOverlay(ui);
  const qualityChoice = loadQualityChoice();
  const quality = resolveQuality(qualityChoice);
  const time = loadTimeOfDay();
  let settings = loadSettings();

  const sound = new SoundSystem();
  sound.unlockOnGesture();
  // clique nos botões das telas (menu, opções, pausa, fim de jogo)
  ui.addEventListener("click", (e) => {
    if ((e.target as Element).closest?.(".menu button, .screen button, .hud-buttons-top button")) sound.click();
  });

  const game = new Game(canvas, ui, quality, time);
  game.sound = sound;
  try {
    await game.init();
  } catch (err) {
    console.error(err);
    loading.error("Não foi possível iniciar o 3D neste navegador. Atualize o navegador e tente de novo.");
    return;
  }

  const applySettings = () => {
    game.setUniforms(settings.myUniform, settings.oppUniform);
    game.touchControls?.setLayout(settings.joystick, BUTTON_SCALE[settings.buttons]);
    game.touchControls?.setAttackMode(settings.attackButtons);
    sound.setEnabled(settings.sfx, settings.music);
    menu.setSummary(settings);
  };

  let watching = false;
  const play = (watch: boolean) => {
    watching = watch;
    if (isTouchDevice()) void enterFullscreenLandscape();
    menu.show(false);
    gameOver.hide();
    sound.setMusic(false);
    game.start({ ...settings, watch });
  };
  const toMenu = () => {
    pause.show(false);
    gameOver.hide();
    options.show(false);
    game.startDemo();
    sound.setMusic(true);
    menu.show(true);
  };

  const options = new OptionsScreen(ui, QUALITY_LABEL[detectQuality()], (r: OptionsResult) => {
    settings = r.settings;
    saveSettings(settings);
    if (r.quality !== qualityChoice || r.time !== time) {
      // Gráficos ou horário recriam a cena: mais simples recarregar a página (volta ao menu).
      saveQualityChoice(r.quality);
      saveTimeOfDay(r.time);
      location.reload();
      return;
    }
    applySettings();
    menu.show(true);
  }, isTouchDevice());

  const menu = new MainMenu(ui, {
    play: () => play(false),
    options: () => {
      menu.show(false);
      options.open({ settings, quality: qualityChoice, time }, "Gráficos e horário recarregam o jogo.");
    },
  }, isIOS() && !isStandalone());

  const gameOver = new GameOverScreen(ui, () => play(watching), toMenu);
  const rotate = new RotateOverlay(ui, isTouchDevice());
  const pause = new PauseScreen(ui, () => game.setPaused(false), toMenu);

  game.paused = () => rotate.visible || document.hidden;
  game.onGameOver = (won, score) => gameOver.show(won, score, watching ? game.teamNames : null);
  game.onPauseChange = (on) => pause.show(on);
  game.onMenu = toMenu;

  sound.onTrackChange = (title) => menu.setNowPlaying(title);
  applySettings();
  loading.hide();
  toMenu();

  // Atalhos para testes automáticos/depuração no console.
  (window as unknown as { __game: Game }).__game = game;
}

void boot();
