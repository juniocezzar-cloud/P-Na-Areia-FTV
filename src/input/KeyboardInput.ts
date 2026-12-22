import type { InputSource, RawInput } from "./InputState";

/**
 * Teclado (para testes no computador):
 *   WASD / setas = mover · Espaço = pular · J = toque/passe · K = ataque (automático) · L = pingo
 *   1 = chapa · 2 = shark · 3 = peito · 4 = cabeça (ataques escolhidos)
 *   Q ou Tab = trocar jogador · C = trocar câmera · P ou Esc = pausar
 */
export class KeyboardInput implements InputSource {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private enabled = true;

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
    const kinds = [["Digit1", "chapa"], ["Digit2", "shark"], ["Digit3", "peito"], ["Digit4", "cabeca"]] as const;
    for (const [code, kind] of kinds) if (p(code)) { out.attack = true; out.attackKind = kind; }
    out.pingo ||= p("KeyL") || p("KeyV");
    out.pause ||= p("KeyP") || p("Escape");
    out.switchPlayer ||= p("KeyQ") || p("Tab");
    out.toggleCamera ||= p("KeyC");
    this.pressed.clear();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.down.clear();
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onDown);
    window.removeEventListener("keyup", this.onUp);
    window.removeEventListener("blur", this.onBlur);
  }
}
