import type { TeamId } from "../config/court";
import type { SharkFall } from "./SharkTiming";

export type BodyPart = "pe" | "coxa" | "peito" | "ombro" | "cabeca";
export type PlayerAnim = "idle" | "ready" | "run" | "run_back" | "strafe_l" | "strafe_r" | "turn_l" | "turn_r" | "fall_side" | "fall_front" | "getup" | "jump" | "touch_pe" | "touch_coxa" | "touch_peito" | "touch_ombro" | "touch_cabeca" | "kick" | "serve" | "shark" | "peitada" | "ombrada" | "celebrate";
/** Ação pedida pelo jogador: toque/passe, ataque forte ou pingo (bola curta e colocada). */
export type PlayerAction = "touch" | "attack" | "pingo";
/**
 * Toque ou golpe escolhido nos botões do celular (sem escolha = o jogo decide pela altura da bola).
 * Recepção/levantada: ombro, cabeça, chapa ou peito. Ataque: ombro, cabeça ou shark.
 */
export type AttackKind = "chapa" | "shark" | "peito" | "ombro" | "cabeca";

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
  /** Para onde o corpo está girando (o giro é gradual, não instantâneo). */
  targetFacing: number;
  onGround: boolean;
  /** Ação guardada esperando a bola chegar ao alcance. */
  pendingAction: PlayerAction | null;
  /** Toque/golpe pedido junto com a ação pendente (null = automático). */
  pendingKind: AttackKind | null;
  /** Força escolhida na barra (0 a ~1,2; verde entre 0,39 e 0,81). null = sem barra (toque automático). */
  pendingPower: number | null;
  pendingTime: number;
  /** Há quanto tempo o botão da ação pendente foi apertado. */
  pressAge: number;
  /** Há quanto tempo a bola está ao alcance sem ser tocada (para medir atraso). */
  reachTime: number;
  cooldown: number;
  anim: PlayerAnim;
  animTime: number;
  /** Segundos entre o início do golpe e o contato com a bola (a animação começa antes do toque). */
  animLead: number;
  /** Altura da bola (acima dos pés) no contato: escolhe o momento do golpe que encontra a bola. */
  animContactY: number;
  /** Travado (ex.: sacador antes do saque). */
  locked: boolean;
  /** Bola em jogo: parado, fica na base de espera (joelhos flexionados) em vez da pose relaxada. */
  ready: boolean;
  /** Como cai depois do shark: meio de lado (e levanta da areia) ou de quatro apoios. */
  fall: SharkFall;
}

export function createPlayerState(id: number, team: TeamId, slot: 0 | 1, name: string): PlayerState {
  return {
    id, team, slot, name,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    facing: team === 0 ? 0 : Math.PI, targetFacing: team === 0 ? 0 : Math.PI,
    onGround: true, pendingAction: null, pendingKind: null, pendingPower: null, pendingTime: 0, pressAge: 0, reachTime: 0, cooldown: 0,
    anim: "idle", animTime: 0, animLead: 0, animContactY: 0, locked: false, ready: false, fall: "side",
  };
}

/** Caído na areia (depois do shark) ou levantando: não corre nem toca na bola. */
export function isDown(p: Pick<PlayerState, "anim">): boolean {
  return p.anim === "fall_side" || p.anim === "fall_front" || p.anim === "getup";
}

/** No shark (do último passo até cair) ou caído: o corpo não obedece ao joystick. */
export function isBusy(p: Pick<PlayerState, "anim">): boolean {
  return p.anim === "shark" || isDown(p);
}
