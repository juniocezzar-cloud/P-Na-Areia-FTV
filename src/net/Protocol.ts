/**
 * MULTIPLAYER — AINDA NÃO IMPLEMENTADO. Só os tipos e a interface de transporte,
 * para que a próxima etapa encaixe sem reescrever o jogo.
 *
 * Modelo planejado (host autoritativo):
 *  - cada celular envia apenas o seu PlayerCommand (entrada) a cada quadro;
 *  - um "host" (o criador da sala ou um servidor) roda MatchRules + física da bola
 *    e manda um GameSnapshot ~20x por segundo;
 *  - os outros interpolam o snapshot e preveem o próprio movimento localmente.
 *
 * No modo local (hoje), Game.ts faz o papel do host e a IA gera os comandos.
 */
import type { BallSnapshot } from "../ball/BallState";
import type { MatchSnapshot } from "../match/MatchRules";
import type { PlayerCommand } from "../player/PlayerCommand";
import type { PlayerState } from "../player/PlayerState";

export interface GameSnapshot {
  tick: number;
  match: MatchSnapshot;
  ball: BallSnapshot;
  players: Pick<PlayerState, "id" | "x" | "y" | "z" | "vx" | "vy" | "vz" | "facing" | "anim" | "animTime">[];
}

export type NetMessage =
  | { type: "join"; roomCode: string; name: string }
  | { type: "assign"; playerId: number }
  | { type: "input"; tick: number; playerId: number; cmd: PlayerCommand }
  | { type: "snapshot"; snapshot: GameSnapshot }
  | { type: "start"; target: 12 | 18 }
  | { type: "leave"; playerId: number };

/** Implementações futuras: SupabaseTransport, WebSocketTransport, ColyseusTransport. */
export interface Transport {
  connect(roomCode: string): Promise<void>;
  send(msg: NetMessage): void;
  onMessage(handler: (msg: NetMessage) => void): void;
  disconnect(): void;
}

/** Gera um código de sala curto e fácil de ditar (sem 0/O, 1/I). */
export function makeRoomCode(rng = Math.random): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 5 }, () => chars[Math.floor(rng() * chars.length)]).join("");
}
