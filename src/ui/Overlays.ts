/** Aviso para girar o celular (modo retrato em aparelho touch). */
export class RotateOverlay {
  private el: HTMLDivElement;
  private mq = window.matchMedia("(orientation: portrait)");

  constructor(parent: HTMLElement, private isTouch: boolean) {
    this.el = document.createElement("div");
    this.el.className = "screen rotate hidden";
    this.el.innerHTML = `<div class="phone"></div><h2>Gire o celular</h2><p>O jogo é jogado com o celular deitado (paisagem).</p>`;
    parent.appendChild(this.el);
    const check = () => this.el.classList.toggle("hidden", !(this.isTouch && this.mq.matches));
    this.mq.addEventListener("change", check);
    window.addEventListener("resize", check);
    check();
  }

  get visible(): boolean {
    return !this.el.classList.contains("hidden");
  }
}

/** Tela de carregamento enquanto o Havok (WebAssembly) e a cena carregam. */
export class LoadingOverlay {
  private el: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "screen loading";
    this.el.innerHTML = `<h1>Pé Na Areia <span>FTV</span></h1><p>Carregando…</p>`;
    parent.appendChild(this.el);
  }
  error(msg: string): void {
    this.el.innerHTML = `<h2>Ops!</h2><p>${msg}</p>`;
  }
  hide(): void {
    this.el.remove();
  }
}

/** Tela de pausa. */
export class PauseScreen {
  private el: HTMLDivElement;
  constructor(parent: HTMLElement, onResume: () => void, onMenu: () => void) {
    this.el = document.createElement("div");
    this.el.className = "screen hidden";
    this.el.innerHTML = `<h1>Pausado</h1>
      <div class="row"><button class="btn" data-resume>Continuar</button><button class="chip" data-menu>Sair para o menu</button></div>`;
    parent.appendChild(this.el);
    this.el.querySelector("[data-resume]")!.addEventListener("click", onResume);
    this.el.querySelector("[data-menu]")!.addEventListener("click", onMenu);
  }
  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }
}

/** Tela de fim de jogo. */
export class GameOverScreen {
  private el: HTMLDivElement;
  constructor(parent: HTMLElement, onAgain: () => void, onMenu: () => void) {
    this.el = document.createElement("div");
    this.el.className = "screen hidden";
    this.el.innerHTML = `<h1 data-title></h1><p data-score></p>
      <div class="row"><button class="btn" data-again>Jogar de novo</button><button class="chip" data-menu>Menu</button></div>`;
    parent.appendChild(this.el);
    this.el.querySelector("[data-again]")!.addEventListener("click", onAgain);
    this.el.querySelector("[data-menu]")!.addEventListener("click", onMenu);
  }
  /** `names` só no modo assistir (as duas duplas são da CPU). */
  show(won: boolean, score: [number, number], names: [string, string] | null = null): void {
    this.el.querySelector("[data-title]")!.innerHTML = names ? `Vitória: ${score[0] > score[1] ? names[0] : names[1]}` : won ? "Vitória! 🏆" : "Derrota";
    const [a, b] = names ?? ["Você", "CPU"];
    this.el.querySelector("[data-score]")!.textContent = `${a} ${score[0]} × ${score[1]} ${b}`;
    this.el.classList.remove("hidden");
  }
  hide(): void {
    this.el.classList.add("hidden");
  }
}

/** Tenta tela cheia + travar em paisagem (Android). No iPhone, use "Adicionar à Tela de Início". */
export async function enterFullscreenLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.("landscape");
  } catch {
    /* sem suporte (iPhone/desktop): segue normalmente */
  }
}
