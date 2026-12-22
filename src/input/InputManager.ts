import type { PlayerCommand } from "../player/PlayerCommand";
import { emptyRaw, type ButtonPanel, type InputSource, type RawInput } from "./InputState";

/**
 * Junta todas as fontes de entrada locais e converte para PlayerCommand
 * (coordenadas do mundo), usando a direção da câmera.
 */
export class InputManager {
  private raw: RawInput = emptyRaw();

  constructor(private sources: InputSource[]) {}

  /** Lê as fontes. Chame uma vez por quadro, antes de usar `raw`. */
  poll(): RawInput {
    const r = this.raw;
    Object.assign(r, emptyRaw());
    for (const s of this.sources) s.poll(r);
    return r;
  }

  /**
   * Converte a entrada de tela em comando no mundo.
   * forwardX/forwardZ: direção "para frente" da câmera projetada no chão (normalizada).
   */
  static toCommand(r: RawInput, forwardX: number, forwardZ: number, out: PlayerCommand): PlayerCommand {
    // direita da câmera = frente girada 90° no sentido horário (vista de cima)
    const rightX = forwardZ, rightZ = -forwardX;
    out.moveX = forwardX * r.moveY + rightX * r.moveX;
    out.moveZ = forwardZ * r.moveY + rightZ * r.moveX;
    out.jump = r.jump;
    const pick = r.pick;
    out.touch = r.touch || pick?.action === "touch";
    out.attack = r.attack || pick?.action === "attack";
    out.kind = pick?.kind ?? null;
    out.power = pick?.power ?? null;
    out.charging = r.charge ? { ...r.charge } : null;
    out.pingo = r.pingo;
    return out;
  }

  setEnabled(on: boolean): void {
    for (const s of this.sources) s.setEnabled(on);
  }

  /** Avisa as fontes quais botões de toque/golpe valem agora. */
  setPanel(panel: ButtonPanel): void {
    for (const s of this.sources) s.setPanel?.(panel);
  }
}
