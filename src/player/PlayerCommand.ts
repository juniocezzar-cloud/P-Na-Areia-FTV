import type { AttackKind } from "./PlayerState";

/**
 * Comando de um jogador em um quadro. É a ÚNICA forma de controlar um boneco:
 * teclado, touch, IA e (no futuro) a rede produzem PlayerCommand.
 * Direções em coordenadas do mundo (já convertidas a partir da câmera).
 */
export interface PlayerCommand {
  /** Movimento desejado no plano XZ, comprimento de 0 a 1. */
  moveX: number;
  moveZ: number;
  /** Botões apertados NESTE quadro (borda de subida). */
  jump: boolean;
  touch: boolean;
  attack: boolean;
  /** Golpe escolhido junto com o ataque (botões CHAPA/SHARK/PEITO/CABEÇA); null = automático. */
  attackKind: AttackKind | null;
  pingo: boolean;
}

export const emptyCommand = (): PlayerCommand => ({ moveX: 0, moveZ: 0, jump: false, touch: false, attack: false, attackKind: null, pingo: false });
