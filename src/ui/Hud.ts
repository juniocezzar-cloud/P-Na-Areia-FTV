import type { MatchSnapshot } from "../match/MatchRules";
import type { TimingGrade } from "../player/Skills";
import { FORCE, forceZone } from "../player/Force";

const GRADE_TEXT: Record<TimingGrade, string> = {
  perfeito: "PERFEITO!", bom: "BOM", cedo: "CEDO", atrasado: "ATRASADO", fraco: "FRACO", forte: "ESTOUROU",
};

/** Placar, toques de cada dupla, nome dos golpes, nota do timing e botões do topo. */
export class Hud {
  readonly el: HTMLDivElement;
  private pts: HTMLElement[];
  private serve: HTMLElement[];
  private dots: HTMLElement[][];
  private target: HTMLElement;
  private toastEl: HTMLDivElement;
  private shotEl: HTMLDivElement;
  private gradeEl: HTMLDivElement;
  private fpsEl: HTMLDivElement;
  private powerEl: HTMLDivElement;
  private needleEl: HTMLDivElement;
  private forceEl: HTMLDivElement;
  private forceFill: HTMLDivElement;
  private forcePct: HTMLDivElement;
  private forceTimer = 0;
  private toastTimer = 0;
  private lastMeta = "";
  private shotTimer = 0;
  private gradeTimer = 0;

  constructor(parent: HTMLElement, onCamera: () => void, onPause: () => void, onFullscreen: (() => void) | null) {
    this.el = document.createElement("div");
    this.el.className = "hud";
    const dots = (t: string) => `<span class="dots ${t}"><i></i><i></i><i></i></span>`;
    this.el.innerHTML = `
      <div class="hud-top">
        <div class="score">
          <div class="team a"><span class="serve"></span><span class="nm">VOCÊ</span><span class="pts">0</span></div>
          <div class="meta"><span data-target>até 18</span></div>
          <div class="team b"><span class="pts">0</span><span class="nm">CPU</span><span class="serve"></span></div>
        </div>
        <div class="touches"><span class="tlabel">toques</span>${dots("a")}<span class="sep"></span>${dots("b")}</div>
      </div>
      <div class="hud-buttons-top">
        <button class="chip" data-full>⛶ Tela cheia</button>
        <button class="chip" data-cam>🎥 Câmera</button>
        <button class="chip" data-pause aria-label="Pausar">❚❚</button>
      </div>
      <div class="shot" style="opacity:0"></div>
      <div class="grade" style="opacity:0"></div>
      <div class="power hidden">
        <div class="power-label">FORÇA DO SAQUE <small>toque de novo para sacar</small></div>
        <div class="power-bar"><div class="power-out"></div><div class="power-needle"></div></div>
        <div class="power-ends"><span>curto</span><span>meio</span><span>fundo</span></div>
      </div>
      <div class="force hidden">
        <div class="force-pct">0%</div>
        <div class="force-bar">
          <div class="force-zone over"></div><div class="force-zone good"></div><div class="force-zone weak"></div>
          <div class="force-fill"></div>
        </div>
        <div class="force-tags"><span>ESTOURA</span><span>BOM</span><span>FRACO</span></div>
      </div>
      <div class="toast" style="opacity:0"></div>
      <div class="fps"></div>`;
    parent.appendChild(this.el);
    this.pts = [...this.el.querySelectorAll<HTMLElement>(".pts")];
    this.serve = [...this.el.querySelectorAll<HTMLElement>(".serve")];
    this.dots = [...this.el.querySelectorAll<HTMLElement>(".dots")].map((d) => [...d.querySelectorAll<HTMLElement>("i")]);
    this.target = this.el.querySelector("[data-target]")!;
    this.toastEl = this.el.querySelector(".toast")!;
    this.shotEl = this.el.querySelector(".shot")!;
    this.gradeEl = this.el.querySelector(".grade")!;
    this.fpsEl = this.el.querySelector(".fps")!;
    this.powerEl = this.el.querySelector(".power")!;
    this.needleEl = this.el.querySelector(".power-needle")!;
    this.forceEl = this.el.querySelector(".force")!;
    this.forceFill = this.el.querySelector(".force-fill")!;
    this.forcePct = this.el.querySelector(".force-pct")!;
    // faixas da barra na escala dela (0 a FORCE.cap)
    const pc = (v: number) => `${(v / FORCE.cap * 100).toFixed(1)}%`;
    const zones = this.el.querySelectorAll<HTMLElement>(".force-zone");
    zones[0].style.bottom = pc(FORCE.max); zones[0].style.top = "0";
    zones[1].style.bottom = pc(FORCE.min); zones[1].style.height = pc(FORCE.max - FORCE.min);
    zones[2].style.bottom = "0"; zones[2].style.height = pc(FORCE.min);
    const tags = this.el.querySelectorAll<HTMLElement>(".force-tags span");
    tags[0].style.bottom = pc((FORCE.max + FORCE.cap) / 2);
    tags[1].style.bottom = pc((FORCE.min + FORCE.max) / 2);
    tags[2].style.bottom = pc(FORCE.min / 2);
    this.el.querySelector("[data-cam]")!.addEventListener("click", (e) => { (e.currentTarget as HTMLElement).blur(); onCamera(); });
    this.el.querySelector("[data-pause]")!.addEventListener("click", onPause);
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
    const sets = m.setsToWin > 1 ? `<small>sets ${m.sets[0]}–${m.sets[1]}</small>` : "";
    const meta = (m.phase === "saque" ? "saque" : `até ${m.target}`) + sets;
    if (meta !== this.lastMeta) { this.target.innerHTML = meta; this.lastMeta = meta; }
    for (const team of [0, 1] as const) {
      const n = m.phase === "jogo" && m.touchTeam === team ? m.touches : 0;
      this.dots[team].forEach((d, i) => d.classList.toggle("on", i < n));
    }
    this.fpsEl.textContent = `${Math.round(fps)} fps · ${qualityLabel}`;
    this.toastTimer = fade(this.toastEl, this.toastTimer, dt);
    this.shotTimer = fade(this.shotEl, this.shotTimer, dt);
    this.gradeTimer = fade(this.gradeEl, this.gradeTimer, dt);
    if (this.forceTimer > 0) {
      this.forceTimer -= dt;
      if (this.forceTimer <= 0) this.forceEl.classList.add("hidden");
    }
  }

  /**
   * Barra de força ao lado do jogador. `power` null: some (se não estiver mostrando onde travou);
   * `locked`: o botão foi solto (ou o toque saiu) e a barra fica parada um instante nessa força.
   * x/y: posição na tela (px) dos pés do jogador; sem ela, fica onde estava.
   */
  force(power: number | null, locked = false, x?: number, y?: number): void {
    if (power === null) {
      if (this.forceTimer <= 0) this.forceEl.classList.add("hidden");
      return;
    }
    if (!locked && this.forceTimer > 0 && this.forceEl.classList.contains("locked")) this.forceTimer = 0;
    const zone = forceZone(power);
    this.forceEl.className = `force ${zone}${locked ? " locked" : ""}`;
    this.forceFill.style.height = `${(Math.min(power, FORCE.cap) / FORCE.cap * 100).toFixed(1)}%`;
    this.forcePct.textContent = `${Math.round(power * 100)}%${locked && zone === "bom" ? " ✓" : ""}`;
    if (x !== undefined && y !== undefined && (x || y)) {
      // à direita do jogador, sem sair da tela
      const w = window.innerWidth, h = window.innerHeight;
      // (x, y) = pés do jogador: a barra fica em pé ao lado dele, com a base na altura dos pés
      this.forceEl.style.left = `${Math.max(8, Math.min(w - 76, x + 26))}px`;
      this.forceEl.style.top = `${Math.max(66, Math.min(h - 130, y - 118))}px`;
    }
    if (locked) this.forceTimer = 0.8;
  }

  /** Mensagem grande no meio (pontos, faltas). */
  toast(text: string, seconds = 1.6): void {
    this.toastEl.innerHTML = text;
    this.toastEl.style.opacity = "1";
    this.toastTimer = seconds;
  }

  /** Nome do golpe (ex.: "Shark attack na diagonal"). */
  shot(name: string, team: 0 | 1, big: boolean): void {
    this.shotEl.textContent = name;
    this.shotEl.className = `shot team${team}${big ? " big" : ""}`;
    this.shotEl.style.opacity = "1";
    this.shotTimer = big ? 1.4 : 0.9;
  }

  /** Nota do tempo do toque do jogador. */
  /** Barra de força do saque: 0..1 mostra a agulha; null esconde. */
  servePower(p: number | null): void {
    this.powerEl.classList.toggle("hidden", p === null);
    if (p !== null) this.needleEl.style.left = `${(p * 100).toFixed(1)}%`;
  }

  grade(g: TimingGrade): void {
    this.gradeEl.textContent = GRADE_TEXT[g];
    this.gradeEl.className = `grade ${g}`;
    this.gradeEl.style.opacity = "1";
    this.gradeTimer = 0.8;
  }

  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }

  /** Nomes das duplas no placar. */
  names: [string, string] = ["Você", "CPU"];
  setNames(a: string, b: string): void {
    this.names = [a, b];
    const nm = this.el.querySelectorAll<HTMLElement>(".nm");
    nm[0].textContent = a.toUpperCase();
    nm[1].textContent = b.toUpperCase();
  }

  /** Cor de cada dupla no placar e nos toques. */
  setTeams(a: string, b: string): void {
    this.el.style.setProperty("--team-a", a);
    this.el.style.setProperty("--team-b", b);
  }
}

function fade(el: HTMLElement, timer: number, dt: number): number {
  if (timer <= 0) return 0;
  timer -= dt;
  if (timer <= 0) el.style.opacity = "0";
  return timer;
}
