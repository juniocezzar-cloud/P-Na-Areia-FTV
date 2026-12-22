import type { InputSource, RawInput } from "./InputState";
import type { AttackKind } from "../player/PlayerState";

/** Botões de ataque separados: cada um pede um golpe. */
const ATTACK_BUTTONS: Array<[AttackKind, string]> = [["chapa", "CHAPA"], ["shark", "SHARK"], ["peito", "PEITO"], ["cabeca", "CABEÇA"]];

/**
 * Controles touch: joystick virtual (aparece onde o polegar esquerdo encosta)
 * e botões de ação à direita. Suporta vários dedos ao mesmo tempo.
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

  /**
   * Preferências do controle: analógico flutuante (aparece onde o polegar encosta)
   * ou fixo (sempre no mesmo lugar), e o tamanho dos botões.
   */
  /** Ataque em quatro botões (CHAPA/SHARK/PEITO/CABEÇA) ou num só (ATAQUE: o jogo escolhe o golpe). */
  setAttackMode(mode: "separados" | "um"): void {
    this.el.classList.toggle("atk-um", mode === "um");
  }

  setLayout(joystick: "flutuante" | "fixo", buttonScale: number): void {
    this.fixedJoy = joystick === "fixo";
    this.el.classList.toggle("joy-fixed", this.fixedJoy);
    this.el.style.setProperty("--btn-scale", String(buttonScale));
    if (this.joyId === null) this.base.classList.toggle("hidden", !this.fixedJoy);
  }

  /** Centro do analógico fixo, na tela. */
  private fixedCenter(): { x: number; y: number } {
    const r = this.base.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "touch";
    this.el.innerHTML = `
      <div class="joy-zone"><div class="joy-base hidden"><div class="joy-knob"></div></div></div>
      <div class="action-pad">
        <div class="abtn switch" data-a="switchPlayer">TROCAR</div>
        <div class="abtn jump" data-a="jump">PULAR</div>
        <div class="abtn pingo" data-a="pingo">PINGO</div>
        <div class="abtn attack" data-a="attack">ATAQUE</div>
        ${ATTACK_BUTTONS.map(([k, label]) => `<div class="abtn atk atk-${k}" data-a="atk:${k}">${label}</div>`).join("")}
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

    this.el.querySelectorAll<HTMLDivElement>(".abtn").forEach((b) => {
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
    for (const [k] of ATTACK_BUTTONS) if (this.pressed.has(`atk:${k}`)) { out.attack = true; out.attackKind = k; }
    out.pingo ||= this.pressed.has("pingo");
    out.switchPlayer ||= this.pressed.has("switchPlayer");
    this.pressed.clear();
  }

  setEnabled(on: boolean): void {
    this.el.classList.toggle("hidden", !on);
    if (!on) {
      this.joyId = null; this.joy = { x: 0, y: 0 };
      this.knob.style.transform = "translate(-50%, -50%)";
      if (!this.fixedJoy) this.base.classList.add("hidden");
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
