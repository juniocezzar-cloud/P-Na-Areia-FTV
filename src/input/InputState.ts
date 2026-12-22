import type { AttackKind } from "../player/PlayerState";

/**
 * Entrada "crua" do dispositivo, em coordenadas de TELA.
 * moveX: direita +, moveY: para cima (frente) +.
 */
export interface RawInput {
  moveX: number;
  moveY: number;
  jump: boolean;
  touch: boolean;
  attack: boolean;
  /** Golpe do botão de ataque apertado (null = ATAQUE automático). */
  attackKind: AttackKind | null;
  pingo: boolean;
  switchPlayer: boolean;
  pause: boolean;
  toggleCamera: boolean;
}

export interface InputSource {
  /** Lê o estado atual. Botões são "apertou neste quadro". */
  poll(out: RawInput): void;
  setEnabled(on: boolean): void;
  dispose(): void;
}

export const emptyRaw = (): RawInput => ({
  moveX: 0, moveY: 0, jump: false, touch: false, attack: false, attackKind: null, pingo: false, switchPlayer: false, toggleCamera: false, pause: false,
});
