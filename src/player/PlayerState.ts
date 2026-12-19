import type { TeamId } from "../config/court";

export type BodyPart = "pe" | "coxa" | "peito" | "cabeca";
export type PlayerAnim = "idle" | "run" | "jump" | "touch_pe" | "touch_coxa" | "touch_peito" | "touch_cabeca" | "kick" | "celebrate";

/** Estado de um jogador como dados puros (serializável para rede). */
export interface PlayerState {
  id: number;
  team: TeamId;
  /** Índice dentro da dupla (0 ou 1). */
  slot: 0 | 1;
  name: string;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Direção para onde o corpo aponta (radianos, em torno de Y). */
  facing: number;
  onGround: boolean;
  /** Ação guardada esperando a bola chegar ao alcance. */
  pendingAction: "touch" | "attack" | null;
  pendingTime: number;
  cooldown: number;
  anim: PlayerAnim;
  animTime: number;
  /** Travado (ex.: sacador antes do saque). */
  locked: boolean;
}

export function createPlayerState(id: number, team: TeamId, slot: 0 | 1, name: string): PlayerState {
  return {
    id, team, slot, name,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    facing: team === 0 ? 0 : Math.PI,
    onGround: true, pendingAction: null, pendingTime: 0, cooldown: 0,
    anim: "idle", animTime: 0, locked: false,
  };
}
