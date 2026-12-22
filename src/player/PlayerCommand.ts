import type { AttackKind, PlayerAction } from "./PlayerState";

/** Botão de toque/golpe sendo segurado: a barra de força sobe enquanto ele está apertado. */
export interface Charge {
  /** Número do aperto (o mesmo enquanto o dedo não sai do botão). */
  id: number;
  action: Extract<PlayerAction, "touch" | "attack">;
  kind: AttackKind;
  /** Força atual (0 a ~1,2). */
  power: number;
}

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
  /** Toque/golpe escolhido no botão (ombro, cabeça, chapa, peito, shark); null = automático. */
  kind: AttackKind | null;
  /** Força travada ao soltar o botão (null = sem barra). */
  power: number | null;
  /** Botão segurado agora (a ação fica armada com a força do momento). */
  charging: Charge | null;
  pingo: boolean;
}

export const emptyCommand = (): PlayerCommand => ({ moveX: 0, moveZ: 0, jump: false, touch: false, attack: false, kind: null, power: null, charging: null, pingo: false });
