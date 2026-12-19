import { COURT, teamSide, type TeamId } from "../config/court";
import { BODY_PARTS, PHYSICS, PLAYER } from "../config/gameplay";
import type { Vec3Like } from "../ball/BallState";
import type { BodyPart, PlayerAnim, PlayerState } from "./PlayerState";

/**
 * Fundamentos do futevôlei como funções puras: dado o jogador, a bola e o
 * contexto da jogada, decide a parte do corpo e calcula a velocidade da bola.
 * Não existe toque com as mãos: só pé, coxa, peito e cabeça.
 */
export type Fundamental = "saque" | "recepcao" | "levantada" | "passe_por_cima" | "ataque";

export interface TouchContext {
  /** Quantos toques a dupla já deu ANTES deste (0, 1 ou 2). */
  teamTouches: number;
  /** Posição do parceiro (alvo da levantada). */
  partner: Vec3Like;
  /** Mira do jogador (-1 a 1 no eixo Z), vinda do joystick ou da IA. */
  aimZ: number;
  /** Profundidade da mira (0 = curta, 1 = fundo), usada pela IA. */
  aimDepth?: number;
  /** 0 = perfeito, 1 = erro normal, >1 = erra mais (dificuldade da IA). */
  errorScale: number;
  rng: () => number;
}

export interface TouchResult {
  fundamental: Fundamental;
  part: BodyPart;
  anim: PlayerAnim;
  velocity: Vec3Like;
  spin: number;
}

/** A bola está ao alcance do jogador? Retorna a altura relativa aos pés, ou null. */
export function ballInReach(p: PlayerState, ball: Vec3Like): number | null {
  const dx = ball.x - p.x, dz = ball.z - p.z;
  const horizontal = Math.hypot(dx, dz);
  const rel = ball.y - p.y;
  const reach = PLAYER.reach + (p.onGround ? 0 : 0.2);
  if (horizontal > reach || rel < 0 || rel > PLAYER.maxContactHeight) return null;
  return rel;
}

export function partForHeight(rel: number): BodyPart {
  if (rel < BODY_PARTS.foot) return "pe";
  if (rel < BODY_PARTS.thigh) return "coxa";
  if (rel < BODY_PARTS.chest) return "peito";
  return "cabeca";
}

/** Erro de precisão (em metros) de cada parte do corpo. */
const PART_ERROR: Record<BodyPart, number> = { pe: 0.9, coxa: 0.6, peito: 0.35, cabeca: 0.5 };

export function planTouch(p: PlayerState, ball: Vec3Like, action: "touch" | "attack", ctx: TouchContext): TouchResult {
  const side = teamSide(p.team);
  const rel = Math.max(0, ball.y - p.y);
  let part = partForHeight(rel);
  const noise = () => (ctx.rng() * 2 - 1);
  const err = PART_ERROR[part] * ctx.errorScale;

  let fundamental: Fundamental;
  let target: Vec3Like;
  let velocity: Vec3Like;
  let spin = 0;

  const attackAllowed = action === "attack" && rel > 0.9;
  if (attackAllowed || ctx.teamTouches >= 2) {
    // Último toque ou ataque: a bola tem que passar para o outro lado.
    const opp = -side;
    if (attackAllowed) {
      fundamental = "ataque";
      part = rel >= BODY_PARTS.chest + 0.1 ? "cabeca" : "pe";
      const depth = ctx.aimDepth ?? 0.65;
      target = {
        x: opp * (2.8 + depth * 5) + noise() * err,
        y: 0,
        z: clamp(ctx.aimZ * 3.6 + noise() * err, -COURT.halfWidth + 0.3, COURT.halfWidth - 0.3),
      };
      // Mais alto e perto da rede = mais rápido e mais para baixo
      const nearNet = Math.abs(ball.x) < 3;
      const flight = part === "cabeca" ? (nearNet && rel > 1.7 ? 0.72 : 0.9) : nearNet ? 0.78 : 0.95;
      velocity = solveByTime(ball, target, flight);
      spin = 6;
    } else {
      fundamental = "passe_por_cima";
      target = {
        x: opp * (3 + ctx.rng() * 4) + noise() * err,
        y: 0,
        z: clamp(ctx.aimZ * 3 + noise() * err, -COURT.halfWidth + 0.4, COURT.halfWidth - 0.4),
      };
      velocity = solveByApex(ball, target, Math.max(ball.y + 1.2, 4.2));
    }
    velocity = ensureNetClearance(ball, velocity, target);
  } else if (ctx.teamTouches === 1) {
    // Segundo toque: levantada para o parceiro, perto da rede.
    fundamental = "levantada";
    target = {
      x: side * 1.1 + noise() * err * 0.6,
      y: 2.0,
      z: clamp(ctx.partner.z + noise() * err * 0.6, -3.5, 3.5),
    };
    velocity = solveByApex(ball, target, Math.max(ball.y + 1.5, 4.6));
  } else {
    // Primeiro toque: recepção/defesa, mandando a bola alta para o meio da própria quadra.
    fundamental = "recepcao";
    target = {
      x: side * 2.2 + noise() * err,
      y: 1.2,
      z: clamp(ctx.partner.z * 0.6 + noise() * err, -3.5, 3.5),
    };
    velocity = solveByApex(ball, target, Math.max(ball.y + 1.8, 4.8));
  }

  return { fundamental, part, anim: animFor(part, fundamental), velocity, spin };
}

/** Saque: chute da bola parada na areia, por cima da rede, no fundo da quadra adversária. */
export function planServe(team: TeamId, ball: Vec3Like, aimZ: number, errorScale: number, rng: () => number): TouchResult {
  const opp = -teamSide(team);
  const target = {
    x: opp * (5 + rng() * 2.8),
    y: 0,
    z: clamp(aimZ * 3.4 + (rng() * 2 - 1) * 0.8 * errorScale, -COURT.halfWidth + 0.3, COURT.halfWidth - 0.3),
  };
  const v = ensureNetClearance(ball, solveByApex(ball, target, 6.2 + rng() * 1.2), target);
  return { fundamental: "saque", part: "pe", anim: "kick", velocity: v, spin: 3 };
}

function animFor(part: BodyPart, f: Fundamental): PlayerAnim {
  if (f === "ataque" && part === "pe") return "kick";
  return `touch_${part}` as PlayerAnim;
}

/** Velocidade para ir de `a` até `b` passando por uma altura máxima `apex`. */
export function solveByApex(a: Vec3Like, b: Vec3Like, apex: number): Vec3Like {
  const g = PHYSICS.gravity;
  const top = Math.max(apex, a.y + 0.05, b.y + 0.05);
  const vy = Math.sqrt(2 * g * (top - a.y));
  const tUp = vy / g;
  const tDown = Math.sqrt((2 * (top - b.y)) / g);
  const t = tUp + tDown;
  return { x: (b.x - a.x) / t, y: vy, z: (b.z - a.z) / t };
}

/** Velocidade para ir de `a` até `b` em `t` segundos. */
export function solveByTime(a: Vec3Like, b: Vec3Like, t: number): Vec3Like {
  const g = PHYSICS.gravity;
  return { x: (b.x - a.x) / t, y: (b.y - a.y + 0.5 * g * t * t) / t, z: (b.z - a.z) / t };
}

/** Garante que a trajetória passe por cima da rede; se não, aumenta o tempo de voo. */
function ensureNetClearance(a: Vec3Like, v: Vec3Like, target: Vec3Like): Vec3Like {
  const g = PHYSICS.gravity;
  const clearance = COURT.netHeight + 0.25;
  let vel = v;
  for (let i = 0; i < 12; i++) {
    if (Math.abs(vel.x) < 1e-3) return vel;
    const tNet = -a.x / vel.x;
    if (tNet <= 0) return vel;
    const yNet = a.y + vel.y * tNet - 0.5 * g * tNet * tNet;
    if (yNet >= clearance) return vel;
    const tTotal = Math.abs((target.x - a.x) / vel.x);
    vel = solveByTime(a, target, tTotal * 1.12);
  }
  return vel;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
