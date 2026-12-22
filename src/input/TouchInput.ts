import { nextChargeId, PANEL_KINDS, type ButtonPanel, type InputSource, type RawInput } from "./InputState";
import type { Charge } from "../player/PlayerCommand";
import type { AttackKind } from "../player/PlayerState";
import { forceFromHold } from "../player/Force";

const LABEL: Record<AttackKind, string> = { ombro: "OMBRO", cabeca: "CABEÇA", chapa: "CHAPA", peito: "PEITO", shark: "SHARK" };

/**
 * Desenho do botão: um bonequinho com a parte do corpo do toque acesa (desenho nosso, simples).
 * No shark o boneco está de cabeça para baixo, com o pé no alto.
 */
function figure(kind: AttackKind): string {
  const hi = "#ffd23f";
  const on = (k: AttackKind | AttackKind[]) => ([] as AttackKind[]).concat(k).includes(kind);
  const body = `
    <circle cx="12" cy="4.6" r="2.6" fill="${on("cabeca") ? hi : "none"}" stroke="${on("cabeca") ? hi : "#fff"}" stroke-width="1.6"/>
    <path d="M12 7.4V14 M7.6 9H16.4 M7.6 9 6 13.4 M16.4 9 18 13.4 M12 14 9.2 21 M12 14 ${on(["chapa", "shark"]) ? "16.6 18" : "14.8 21"}"
      stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    ${on("peito") ? `<ellipse cx="12" cy="10.6" rx="2.6" ry="2" fill="${hi}"/>` : ""}
    ${on("ombro") ? `<circle cx="16.4" cy="9" r="2.1" fill="${hi}"/>` : ""}
    ${on(["chapa", "shark"]) ? `<circle cx="16.8" cy="18" r="2" fill="${hi}"/>` : ""}`;
  const g = kind === "shark" ? `<g transform="rotate(200 12 12)">${body}</g>` : body;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${g}</svg>`;
}

/**
 * Controles touch: joystick virtual (aparece onde o polegar esquerdo encosta) e, à direita, os
 * botões da fase da jogada:
 *  - recepção e levantada: OMBRO, CABEÇA, CHAPA e PEITO;
 *  - ataque (depois de dois toques da sua dupla): OMBRO, CABEÇA e SHARK (+ PINGO);
 *  - no seu saque: SACAR.
 * Segure o botão do toque: a barra de força sobe; solte no verde. Controle simples (opção): TOQUE,
 * ATAQUE e PINGO automáticos. Suporta vários dedos ao mesmo tempo.
 */
export class TouchInput implements InputSource {
  readonly el: HTMLDivElement;
  private zone: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private pressed = new Set<string>();
  private readonly radius = 55;
  private fixedJoy = false;
  private panel: ButtonPanel = "toque";
  /** Botão de toque/golpe segurado agora. */
  private charge: { id: number; action: Charge["action"]; kind: AttackKind; t0: number; pointerId: number; btn: HTMLElement } | null = null;
  /** Solto desde o último quadro (com a força travada). */
  private released: Charge | null = null;

  /** Botões por fase (como no futevôlei de verdade: escolhe o toque) ou controle simples (o jogo escolhe). */
  setAttackMode(mode: "fase" | "simples"): void {
    this.el.classList.toggle("simples", mode === "simples");
    this.cancelCharge();
  }

  /**
   * Preferências do controle: analógico flutuante (aparece onde o polegar encosta)
   * ou fixo (sempre no mesmo lugar), e o tamanho dos botões.
   */
  setLayout(joystick: "flutuante" | "fixo", buttonScale: number): void {
    this.fixedJoy = joystick === "fixo";
    this.el.classList.toggle("joy-fixed", this.fixedJoy);
    this.el.style.setProperty("--btn-scale", String(buttonScale));
    if (this.joyId === null) this.base.classList.toggle("hidden", !this.fixedJoy);
  }

  /** Troca os botões pela fase da jogada (um toque que estava sendo segurado é cancelado). */
  setPanel(panel: ButtonPanel): void {
    if (panel === this.panel) return;
    this.panel = panel;
    for (const p of ["toque", "ataque", "saque"]) this.el.classList.toggle(`panel-${p}`, p === panel);
    this.cancelCharge();
  }

  /** Centro do analógico fixo, na tela. */
  private fixedCenter(): { x: number; y: number } {
    const r = this.base.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "touch panel-toque";
    const pick = (action: "touch" | "attack", k: AttackKind, slot: number) =>
      `<div class="abtn pick ${action === "touch" ? "p-toque" : "p-ataque"} k-${k} slot${slot}" data-pick="${action}:${k}">${figure(k)}<span>${LABEL[k]}</span></div>`;
    const slots = (kinds: AttackKind[]) => kinds.map((_, i) => 4 - kinds.length + i + 1);
    this.el.innerHTML = `
      <div class="joy-zone"><div class="joy-base hidden"><div class="joy-knob"></div></div></div>
      <div class="action-pad">
        <div class="panel-title t-toque">ESCOLHA O TOQUE</div>
        <div class="panel-title t-ataque">ATAQUE</div>
        <div class="panel-title t-saque">SAQUE</div>
        ${PANEL_KINDS.toque.map((k, i) => pick("touch", k, slots(PANEL_KINDS.toque)[i])).join("")}
        ${PANEL_KINDS.ataque.map((k, i) => pick("attack", k, slots(PANEL_KINDS.ataque)[i])).join("")}
        <div class="abtn serve-btn" data-a="touch">SACAR</div>
        <div class="abtn switch" data-a="switchPlayer">TROCAR</div>
        <div class="abtn jump" data-a="jump">PULAR</div>
        <div class="abtn pingo" data-a="pingo">PINGO</div>
        <div class="abtn attack" data-a="attack">ATAQUE</div>
        <div class="abtn touch-btn" data-a="touch">TOQUE</div>
      </div>`;
    parent.appendChild(this.el);
    this.zone = this.el.querySelector(".joy-zone")!;
    this.base = this.el.querySelector(".joy-base")!;
    this.knob = this.el.querySelector(".joy-knob")!;

    this.zone.addEventListener("pointerdown", this.onJoyDown);
    window.addEventListener("pointermove", this.onJoyMove, { passive: false });
    window.addEventListener("pointerup", this.onJoyUp);
    window.addEventListener("pointercancel", this.onJoyUp);

    // Botões simples: valem no quadro em que são apertados.
    this.el.querySelectorAll<HTMLDivElement>(".abtn[data-a]").forEach((b) => {
      const action = b.dataset.a!;
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.pressed.add(action);
        b.classList.add("pressed");
        navigator.vibrate?.(8);
      });
      const release = () => b.classList.remove("pressed");
      b.addEventListener("pointerup", release);
      b.addEventListener("pointerleave", release);
      b.addEventListener("pointercancel", release);
    });

    // Botões de toque/golpe: segurar carrega a força, soltar escolhe.
    this.el.querySelectorAll<HTMLDivElement>(".abtn[data-pick]").forEach((b) => {
      const [action, kind] = b.dataset.pick!.split(":") as [Charge["action"], AttackKind];
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (this.charge) return; // um toque de cada vez
        this.charge = { id: nextChargeId(), action, kind, t0: performance.now(), pointerId: e.pointerId, btn: b };
        try { b.setPointerCapture(e.pointerId); } catch { /* sem captura: o pointerup ainda chega no botão */ }
        b.classList.add("pressed");
        navigator.vibrate?.(8);
      });
      const up = (e: PointerEvent) => { if (this.charge?.pointerId === e.pointerId && this.charge.btn === b) this.releaseCharge(); };
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      b.addEventListener("lostpointercapture", up);
    });
  }

  /** Solta o botão segurado: a força fica travada e vai no próximo quadro. */
  private releaseCharge(): void {
    const c = this.charge;
    if (!c) return;
    this.charge = null;
    c.btn.classList.remove("pressed");
    this.released = { id: c.id, action: c.action, kind: c.kind, power: forceFromHold((performance.now() - c.t0) / 1000) };
  }

  private cancelCharge(): void {
    if (!this.charge) return;
    this.charge.btn.classList.remove("pressed");
    this.charge = null;
  }

  private onJoyDown = (e: PointerEvent) => {
    if (this.joyId !== null) return;
    e.preventDefault();
    this.joyId = e.pointerId;
    if (this.fixedJoy) {
      this.joyOrigin = this.fixedCenter();
    } else {
      const r = this.zone.getBoundingClientRect();
      this.joyOrigin = { x: e.clientX, y: e.clientY };
      this.base.style.left = `${e.clientX - r.left}px`;
      this.base.style.top = `${e.clientY - r.top}px`;
    }
    this.base.classList.remove("hidden");
    this.updateKnob(e.clientX, e.clientY);
  };

  private onJoyMove = (e: PointerEvent) => {
    if (e.pointerId !== this.joyId) return;
    e.preventDefault();
    this.updateKnob(e.clientX, e.clientY);
  };

  private onJoyUp = (e: PointerEvent) => {
    if (e.pointerId !== this.joyId) return;
    this.joyId = null;
    this.joy = { x: 0, y: 0 };
    if (!this.fixedJoy) this.base.classList.add("hidden");
    this.knob.style.transform = "translate(-50%, -50%)";
  };

  private updateKnob(cx: number, cy: number) {
    let dx = cx - this.joyOrigin.x, dy = cy - this.joyOrigin.y;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) { dx *= this.radius / len; dy *= this.radius / len; }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / this.radius, ny = -dy / this.radius;
    const mag = Math.hypot(nx, ny);
    // Zona morta pequena e resposta suave
    if (mag < 0.15) this.joy = { x: 0, y: 0 };
    else {
      const k = Math.min(1, (mag - 0.15) / 0.75) / mag;
      this.joy = { x: nx * k, y: ny * k };
    }
  }

  poll(out: RawInput): void {
    if (this.joy.x || this.joy.y) { out.moveX = this.joy.x; out.moveY = this.joy.y; }
    out.jump ||= this.pressed.has("jump");
    out.touch ||= this.pressed.has("touch");
    out.attack ||= this.pressed.has("attack");
    out.pingo ||= this.pressed.has("pingo");
    out.switchPlayer ||= this.pressed.has("switchPlayer");
    this.pressed.clear();
    const c = this.charge;
    if (c) out.charge = { id: c.id, action: c.action, kind: c.kind, power: forceFromHold((performance.now() - c.t0) / 1000) };
    if (this.released) { out.pick = this.released; this.released = null; }
  }

  setEnabled(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
    if (!on) {
      this.joyId = null; this.joy = { x: 0, y: 0 };
      this.knob.style.transform = "translate(-50%, -50%)";
      if (!this.fixedJoy) this.base.classList.add("hidden");
      this.cancelCharge();
      this.released = null;
    }
  }

  dispose(): void {
    window.removeEventListener("pointermove", this.onJoyMove);
    window.removeEventListener("pointerup", this.onJoyUp);
    window.removeEventListener("pointercancel", this.onJoyUp);
    this.el.remove();
  }
}

export const isTouchDevice = (): boolean => "ontouchstart" in window || navigator.maxTouchPoints > 0;
