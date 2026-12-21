/**
 * Correções para navegadores de celular.
 *
 * O Safari do iPhone IGNORA "user-scalable=no": quando um polegar está no joystick
 * e o outro aperta um botão, ele entende como gesto de pinça e vai dando zoom na
 * página até os botões saírem da tela. Aqui bloqueamos esses gestos.
 */
export function preventBrowserZoom(): void {
  const opts = { passive: false } as const;
  const block = (e: Event) => e.preventDefault();

  // Gestos de pinça (exclusivos do Safari)
  document.addEventListener("gesturestart", block, opts);
  document.addEventListener("gesturechange", block, opts);
  document.addEventListener("gestureend", block, opts);

  // Arrastar com dois ou mais dedos não pode virar zoom nem rolagem.
  // Em menus (telas .screen) deixamos rolar com um dedo, para caber em telas pequenas.
  document.addEventListener("touchmove", (e) => {
    const inMenu = (e.target as Element | null)?.closest?.(".screen");
    if (e.touches.length > 1 || !inMenu) e.preventDefault();
  }, opts);

  // Durante a partida (canvas, joystick, botões), nenhum toque vira gesto do navegador.
  document.addEventListener("touchstart", (e) => {
    const t = e.target as Element | null;
    if (t?.closest?.(".touch") || t?.id === "game") e.preventDefault();
  }, opts);

  // Duplo toque rápido não pode dar zoom (exceto em botões de menu, que precisam do clique).
  let lastEnd = 0;
  document.addEventListener("touchend", (e) => {
    const now = performance.now();
    const t = e.target as Element | null;
    const isButton = !!t?.closest?.("button");
    if (now - lastEnd < 350 && !isButton) e.preventDefault();
    lastEnd = now;
  }, opts);
  document.addEventListener("dblclick", block, opts);

  // Se mesmo assim a página ficar com zoom, reaplica a meta viewport para voltar ao normal.
  const vv = window.visualViewport;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (vv && meta) {
    const original = meta.content;
    vv.addEventListener("resize", () => {
      if (vv.scale > 1.01) {
        meta.content = original + ", minimum-scale=1";
        requestAnimationFrame(() => { meta.content = original; });
      }
    });
  }
}

export const isIOS = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

/** Aberto pelo ícone da tela inicial (PWA)? */
export const isStandalone = (): boolean =>
  window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** O navegador permite tela cheia por código? (o iPhone não permite) */
export const canFullscreen = (): boolean => !!document.documentElement.requestFullscreen && !isIOS();
