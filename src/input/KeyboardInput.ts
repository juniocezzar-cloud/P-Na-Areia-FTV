import { nextChargeId, PANEL_KINDS, type ButtonPanel, type InputSource, type RawInput } from "./InputState";
import type { AttackKind } from "../player/PlayerState";
import { forceFromHold } from "../player/Force";

/**
 * Teclado (para testes no computador):
 *   WASD / setas = mover · Espaço = pular · J = toque/passe · K = ataque (automático) · L = pingo
 *   1 a 4 = botões da fase, na ordem da tela (segure para carregar a força e solte no verde):
 *     recepção/levantada 1 ombro · 2 cabeça · 3 chapa · 4 peito; ataque 1 ombro · 2 cabeça · 3 shark
 *   Q ou Tab = trocar jogador · C = trocar câmera · P ou Esc = pausar
 */
export class KeyboardInput implements InputSource {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private enabled = true;
  private panel: ButtonPanel = "toque";
  private charge: { id: number; code: string; action: "touch" | "attack"; kind: AttackKind; t0: number } | null = null;

  setPanel(panel: ButtonPanel): void {
    this.panel = panel;
    this.charge = null;
  }

  private onDown = (e: KeyboardEvent) => {
    const k = e.code;
    if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) e.preventDefault();
    if (!this.down.has(k)) this.pressed.add(k);
    this.down.add(k);
  };
  private onUp = (e: KeyboardEvent) => this.down.delete(e.code);
  private onBlur = () => this.down.clear();

  constructor() {
    window.addEventListener("keydown", this.onDown);
    window.addEventListener("keyup", this.onUp);
    window.addEventListener("blur", this.onBlur);
  }

  poll(out: RawInput): void {
    if (!this.enabled) { this.pressed.clear(); return; }
    const d = (c: string) => this.down.has(c);
    const p = (c: string) => this.pressed.has(c);
    const x = (d("KeyD") || d("ArrowRight") ? 1 : 0) - (d("KeyA") || d("ArrowLeft") ? 1 : 0);
    const y = (d("KeyW") || d("ArrowUp") ? 1 : 0) - (d("KeyS") || d("ArrowDown") ? 1 : 0);
    if (x || y) {
      const len = Math.hypot(x, y);
      out.moveX = x / len;
      out.moveY = y / len;
    }
    out.jump ||= p("Space");
    out.touch ||= p("KeyJ") || p("KeyZ");
    out.attack ||= p("KeyK") || p("KeyX");
    // Teclas 1 a 4: segurar carrega a força; soltar escolhe o toque. No saque, qualquer uma saca.
    const digits = ["Digit1", "Digit2", "Digit3", "Digit4"];
    const now = performance.now();
    if (this.charge && !d(this.charge.code)) {
      const c = this.charge;
      out.pick = { id: c.id, action: c.action, kind: c.kind, power: forceFromHold((now - c.t0) / 1000) };
      this.charge = null;
    }
    digits.forEach((code, i) => {
      if (!p(code)) return;
      if (this.panel === "saque") { out.touch = true; return; }
      const kind = PANEL_KINDS[this.panel][i];
      if (!kind || this.charge) return;
      this.charge = { id: nextChargeId(), code, action: this.panel === "ataque" ? "attack" : "touch", kind, t0: now };
    });
    if (this.charge) {
      const c = this.charge;
      out.charge = { id: c.id, action: c.action, kind: c.kind, power: forceFromHold((now - c.t0) / 1000) };
    }
    out.pingo ||= p("KeyL") || p("KeyV");
    out.pause ||= p("KeyP") || p("Escape");
    out.switchPlayer ||= p("KeyQ") || p("Tab");
    out.toggleCamera ||= p("KeyC");
    this.pressed.clear();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) { this.down.clear(); this.charge = null; }
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onDown);
    window.removeEventListener("keyup", this.onUp);
    window.removeEventListener("blur", this.onBlur);
  }
}
