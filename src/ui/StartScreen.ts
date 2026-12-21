import type { Difficulty } from "../config/gameplay";
import type { QualityChoice } from "../core/Quality";
import type { TimeOfDay } from "../render/Lighting";

export interface StartOptions {
  target: 12 | 18;
  difficulty: Difficulty;
  quality: QualityChoice;
  time: TimeOfDay;
}

/** Tela inicial: escolha de pontos, dificuldade e qualidade gráfica. */
export class StartScreen {
  private el: HTMLDivElement;

  constructor(parent: HTMLElement, initial: StartOptions, detectedLabel: string, onStart: (o: StartOptions) => void, showIosTip = false) {
    const opts = { ...initial };
    this.el = document.createElement("div");
    this.el.className = "screen start";
    this.el.innerHTML = `
      <h1>Pé Na Areia <span>FTV</span></h1>
      <p>Futevôlei 2x2 contra a máquina. Sem mãos!</p>
      <div class="row"><span class="label">Partida</span>
        <button class="chip" data-k="target" data-v="12">12 pontos</button>
        <button class="chip" data-k="target" data-v="18">18 pontos</button></div>
      <div class="row"><span class="label">Adversário</span>
        <button class="chip" data-k="difficulty" data-v="facil">Fácil</button>
        <button class="chip" data-k="difficulty" data-v="normal">Normal</button>
        <button class="chip" data-k="difficulty" data-v="dificil">Difícil</button></div>
      <div class="row"><span class="label">Horário</span>
        <button class="chip" data-k="time" data-v="por_do_sol">Pôr do sol</button>
        <button class="chip" data-k="time" data-v="dia">Dia</button></div>
      <div class="row"><span class="label">Gráficos</span>
        <button class="chip" data-k="quality" data-v="auto">Auto (${detectedLabel})</button>
        <button class="chip" data-k="quality" data-v="baixa">Baixa</button>
        <button class="chip" data-k="quality" data-v="media">Média</button>
        <button class="chip" data-k="quality" data-v="alta">Alta</button></div>
      <button class="btn" data-start>JOGAR</button>
      ${showIosTip ? `<p class="tip">📲 Para jogar em <b>tela cheia</b> no iPhone: toque em <b>Compartilhar</b> ⬆️ e depois em <b>Adicionar à Tela de Início</b>. Abra o jogo pelo ícone criado.</p>` : ""}
      <p class="small">Celular: joystick à esquerda, botões à direita. Computador: WASD/setas, Espaço pula, J toque, K ataque, L pingo, Q troca jogador, C câmera, P pausa.</p>`;
    parent.appendChild(this.el);

    const refresh = () => {
      this.el.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => {
        const k = b.dataset.k as keyof StartOptions;
        b.classList.toggle("on", String(opts[k]) === b.dataset.v);
      });
    };
    this.el.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.k as keyof StartOptions;
        (opts as Record<string, unknown>)[k] = k === "target" ? Number(b.dataset.v) : b.dataset.v;
        refresh();
      }),
    );
    this.el.querySelector("[data-start]")!.addEventListener("click", () => onStart({ ...opts }));
    refresh();
  }

  show(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
  }
}
