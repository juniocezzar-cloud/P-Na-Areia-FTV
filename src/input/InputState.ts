import type { Charge } from "../player/PlayerCommand";
import type { AttackKind } from "../player/PlayerState";

/** Botões que aparecem agora: recepção/levantada, ataque, saque (só SACAR) ou o controle simples. */
export type ButtonPanel = "toque" | "ataque" | "saque";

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
  /** Botão de toque/golpe segurado agora (barra de força subindo). */
  charge: Charge | null;
  /** Botão de toque/golpe solto neste quadro, com a força travada. */
  pick: Charge | null;
  pingo: boolean;
  switchPlayer: boolean;
  pause: boolean;
  toggleCamera: boolean;
}

export interface InputSource {
  /** Lê o estado atual. Botões são "apertou neste quadro". */
  poll(out: RawInput): void;
  setEnabled(on: boolean): void;
  /** Quais botões de toque/golpe valem agora (muda com a fase da jogada). */
  setPanel?(panel: ButtonPanel): void;
  dispose(): void;
}

export const emptyRaw = (): RawInput => ({
  moveX: 0, moveY: 0, jump: false, touch: false, attack: false, charge: null, pick: null, pingo: false, switchPlayer: false, toggleCamera: false, pause: false,
});

/** Número de cada aperto de botão de toque/golpe (único entre teclado e touch). */
let chargeSeq = 0;
export const nextChargeId = (): number => ++chargeSeq;

/** Botões de cada painel, da esquerda para a direita (o teclado usa 1, 2, 3, 4 nessa ordem). */
export const PANEL_KINDS: Record<"toque" | "ataque", AttackKind[]> = {
  toque: ["ombro", "cabeca", "chapa", "peito"],
  ataque: ["ombro", "cabeca", "shark"],
};
