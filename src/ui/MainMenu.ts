import { UNIFORMS, uniformSwatch, type GameSettings, type UniformId } from "../config/settings";
import type { QualityChoice } from "../core/Quality";
import type { TimeOfDay } from "../render/Lighting";

const DIFF_LABEL = { facil: "Fácil", normal: "Normal", dificil: "Difícil" } as const;

/**
 * Menu principal, por cima de uma partida CPU × CPU rodando ao fundo.
 * Cartões: partida rápida, treino e copa (em breve) e opções.
 */
export class MainMenu {
  private el: HTMLDivElement;
  private info: HTMLElement;

  constructor(parent: HTMLElement, handlers: { play: () => void; options: () => void }, showIosTip: boolean) {
    this.el = document.createElement("div");
    this.el.className = "menu hidden";
    this.el.innerHTML = `
      <div class="menu-top">
        <div class="brand">
          <h1>Pé Na Areia <span>FTV</span></h1>
          <p>Futevôlei 2x2 na areia · sem as mãos · até 3 toques</p>
        </div>
        <button class="chip" data-options>⚙️ Opções</button>
      </div>
      <div class="cards">
        <button class="card c-play" data-start>
          <span class="ico">⚡</span><b>Partida rápida</b><small data-info></small>
        </button>
        <button class="card c-train soon" disabled>
          <span class="ico">🎯</span><b>Treino</b><small>Saque, recepção e ataque</small><em>em breve</em>
        </button>
        <button class="card c-cup soon" disabled>
          <span class="ico">🏆</span><b>Copa</b><small>Mata-mata com 8 duplas</small><em>em breve</em>
        </button>
      </div>
      <div class="now-playing hidden" data-np></div>
      ${showIosTip ? `<p class="tip">📲 Tela cheia no iPhone: <b>Compartilhar</b> ⬆️ → <b>Adicionar à Tela de Início</b>, e abra pelo ícone.</p>` : ""}
      <p class="small keys">Computador: WASD/setas movem, Espaço pula, 1 a 4 = botões da fase (segure e solte no verde), J/K toque e ataque automáticos, L pingo, Q troca, C câmera, P pausa.</p>`;
    parent.appendChild(this.el);
    this.info = this.el.querySelector("[data-info]")!;
    this.el.querySelector("[data-start]")!.addEventListener("click", handlers.play);
    this.el.querySelector("[data-options]")!.addEventListener("click", handlers.options);
  }

  /** Resumo da partida configurada, no cartão de partida rápida. */
  setSummary(s: GameSettings): void {
    const sets = s.sets === 3 ? "melhor de 3" : "1 set";
    this.info.textContent = `Sua dupla × CPU · ${DIFF_LABEL[s.difficulty]} · ${s.target} pts · ${sets}`;
  }

  /** Faixa da playlist tocando agora. */
  setNowPlaying(title: string | null): void {
    const np = this.el.querySelector<HTMLElement>("[data-np]")!;
    np.classList.toggle("hidden", !title);
    if (title) np.textContent = `♪ ${title}`;
  }

  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }
}

export interface OptionsResult {
  settings: GameSettings;
  quality: QualityChoice;
  time: TimeOfDay;
}

type Choice = { k: string; v: string; label: string; swatch?: string };

/** Tela de opções: tudo que a pessoa pode ajustar, salvo no aparelho. */
export class OptionsScreen {
  private el: HTMLDivElement;
  private state!: OptionsResult;

  constructor(parent: HTMLElement, detectedLabel: string, private onDone: (r: OptionsResult) => void, isTouch: boolean) {
    this.el = document.createElement("div");
    this.el.className = "screen options hidden";
    const uni = (k: string): Choice[] =>
      (Object.keys(UNIFORMS) as UniformId[]).map((id) => ({ k, v: id, label: UNIFORMS[id].label, swatch: uniformSwatch(id) }));
    const sections: Array<[string, Choice[]]> = [
      ["Pontos por set", [{ k: "target", v: "12", label: "12 pontos" }, { k: "target", v: "18", label: "18 pontos (oficial)" }]],
      ["Sets por partida", [{ k: "sets", v: "1", label: "1 set" }, { k: "sets", v: "3", label: "Melhor de 3" }]],
      ["Adversários", [{ k: "difficulty", v: "facil", label: "Fácil" }, { k: "difficulty", v: "normal", label: "Normal" }, { k: "difficulty", v: "dificil", label: "Difícil" }]],
      ["Uniforme da sua dupla", uni("myUniform")],
      ["Uniforme dos adversários", uni("oppUniform")],
      ["Você controla", [{ k: "control", v: "auto", label: "Troca automática" }, { k: "control", v: "esquerda", label: "Lado esquerdo" }, { k: "control", v: "direita", label: "Lado direito" }]],
      ["Câmera", [{ k: "camera", v: "panoramica", label: "Panorâmica (de lado)" }, { k: "camera", v: "costas", label: "De costas (atrás da sua dupla)" }]],
      ["Ajuda de posicionamento (alvo da bola)", [{ k: "help", v: "true", label: "Ligada" }, { k: "help", v: "false", label: "Desligada" }]],
      ...(isTouch ? [
        ["Analógico no celular", [{ k: "joystick", v: "flutuante", label: "Flutuante (onde tocar)" }, { k: "joystick", v: "fixo", label: "Fixo" }]],
        ["Botões", [{ k: "attackButtons", v: "fase", label: "Por fase: escolhe o toque + força" }, { k: "attackButtons", v: "simples", label: "Simples (TOQUE e ATAQUE automáticos)" }]],
        ["Tamanho dos botões", [{ k: "buttons", v: "pequeno", label: "Pequeno" }, { k: "buttons", v: "normal", label: "Normal" }, { k: "buttons", v: "grande", label: "Grande" }, { k: "buttons", v: "enorme", label: "Enorme" }]],
      ] as Array<[string, Choice[]]> : []),
      ["Efeitos sonoros (bola, apito, torcida)", [{ k: "sfx", v: "true", label: "Ligados" }, { k: "sfx", v: "false", label: "Desligados" }]],
      ["Música do menu (pagode)", [{ k: "music", v: "true", label: "Ligada" }, { k: "music", v: "false", label: "Desligada" }]],
      ["Horário", [{ k: "time", v: "por_do_sol", label: "Pôr do sol" }, { k: "time", v: "dia", label: "Dia" }]],
      ["Gráficos", [{ k: "quality", v: "auto", label: `Automático (${detectedLabel})` }, { k: "quality", v: "baixa", label: "Leve" }, { k: "quality", v: "media", label: "Médio" }, { k: "quality", v: "alta", label: "Alto" }]],
    ];
    this.el.innerHTML = `
      <h2>Opções</h2>
      <div class="opt-list">
        ${sections.map(([title, choices]) => `
          <div class="opt"><span class="opt-title">${title}</span><div class="opt-chips">
            ${choices.map((c) => `<button class="chip${c.swatch ? " sw" : ""}" data-k="${c.k}" data-v="${c.v}">${c.swatch ? `<i style="background:${c.swatch}"></i>` : ""}${c.label}</button>`).join("")}
          </div></div>`).join("")}
        <p class="small" data-note></p>
      </div>
      <button class="btn" data-done>PRONTO</button>`;
    parent.appendChild(this.el);

    this.el.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) =>
      b.addEventListener("click", () => {
        this.set(b.dataset.k!, b.dataset.v!);
        this.refresh();
      }),
    );
    this.el.querySelector("[data-done]")!.addEventListener("click", () => {
      this.show(false);
      this.onDone(this.state);
    });
  }

  private set(k: string, v: string): void {
    const s = this.state.settings as unknown as Record<string, unknown>;
    if (k === "quality") this.state.quality = v as QualityChoice;
    else if (k === "time") this.state.time = v as TimeOfDay;
    else if (k === "target" || k === "sets") s[k] = Number(v);
    else if (k === "help" || k === "sfx" || k === "music") s[k] = v === "true";
    else s[k] = v;
    // As duas duplas não podem ter o mesmo uniforme.
    const st = this.state.settings;
    if (st.myUniform === st.oppUniform) {
      if (k === "myUniform") st.oppUniform = st.myUniform === "azul" ? "laranja" : "azul";
      else st.myUniform = st.oppUniform === "laranja" ? "azul" : "laranja";
    }
  }

  private value(k: string): string {
    if (k === "quality") return this.state.quality;
    if (k === "time") return this.state.time;
    return String((this.state.settings as unknown as Record<string, unknown>)[k]);
  }

  private refresh(): void {
    this.el.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.classList.toggle("on", this.value(b.dataset.k!) === b.dataset.v));
  }

  open(current: OptionsResult, note = ""): void {
    this.state = { settings: { ...current.settings }, quality: current.quality, time: current.time };
    this.el.querySelector("[data-note]")!.textContent = note;
    this.refresh();
    this.show(true);
    this.el.querySelector(".opt-list")!.scrollTop = 0;
  }

  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }
}
