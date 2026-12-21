import type { MatchSnapshot } from "../match/MatchRules";

/** Placar, mensagens e botões do topo (câmera, menu). */
export class Hud {
  readonly el: HTMLDivElement;
  private pts: HTMLElement[];
  private serve: HTMLElement[];
  private meta: HTMLElement;
  private toastEl: HTMLDivElement;
  private fpsEl: HTMLDivElement;
  private toastTimer = 0;

  constructor(parent: HTMLElement, onCamera: () => void, onMenu: () => void, onFullscreen: (() => void) | null) {
    this.el = document.createElement("div");
    this.el.className = "hud";
    this.el.innerHTML = `
      <div class="hud-top">
        <div class="score">
          <div class="team a"><span class="serve"></span><span>VOCÊ</span><span class="pts">0</span></div>
          <div class="meta">até 18<br><span data-touch></span></div>
          <div class="team b"><span class="pts">0</span><span>CPU</span><span class="serve"></span></div>
        </div>
      </div>
      <div class="hud-buttons-top">
        <button class="chip" data-full>⛶ Tela cheia</button>
        <button class="chip" data-cam>🎥 Câmera</button>
        <button class="chip" data-menu>☰</button>
      </div>
      <div class="toast" style="opacity:0"></div>
      <div class="fps"></div>`;
    parent.appendChild(this.el);
    this.pts = [...this.el.querySelectorAll<HTMLElement>(".pts")];
    this.serve = [...this.el.querySelectorAll<HTMLElement>(".serve")];
    this.meta = this.el.querySelector(".meta")!;
    this.toastEl = this.el.querySelector(".toast")!;
    this.fpsEl = this.el.querySelector(".fps")!;
    this.el.querySelector("[data-cam]")!.addEventListener("click", (e) => { (e.target as HTMLElement).blur(); onCamera(); });
    this.el.querySelector("[data-menu]")!.addEventListener("click", onMenu);
    const full = this.el.querySelector<HTMLButtonElement>("[data-full]")!;
    if (onFullscreen) full.addEventListener("click", onFullscreen);
    else full.remove();
    // Some quando já está em tela cheia; volta se o jogador sair (ex.: gesto de voltar no Android).
    const syncFull = () => full.classList.toggle("hidden", !!document.fullscreenElement);
    document.addEventListener("fullscreenchange", syncFull);
    syncFull();
  }

  update(m: MatchSnapshot, dt: number, fps: number, qualityLabel: string): void {
    this.pts[0].textContent = String(m.score[0]);
    this.pts[1].textContent = String(m.score[1]);
    this.serve[0].classList.toggle("on", m.servingTeam === 0);
    this.serve[1].classList.toggle("on", m.servingTeam === 1);
    const touchInfo = m.phase === "jogo" && m.touchTeam !== null ? `toques: ${m.touches}/3` : m.phase === "saque" ? "saque" : "";
    this.meta.innerHTML = `até ${m.target}<br>${touchInfo}`;
    this.fpsEl.textContent = `${Math.round(fps)} fps · ${qualityLabel}`;
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.style.opacity = "0";
    }
  }

  toast(text: string, seconds = 1.6): void {
    this.toastEl.innerHTML = text;
    this.toastEl.style.opacity = "1";
    this.toastTimer = seconds;
  }

  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }
}
