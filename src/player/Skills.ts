import { COURT, teamSide, type TeamId } from "../config/court";
import { BALL, BODY_PARTS, PHYSICS, PLAYER, TEMPO, TOUCH_LEAD, type Tempo } from "../config/gameplay";
import { positionAt, predictAtHeight, type Vec3Like } from "../ball/BallState";
import { isBusy, type AttackKind, type BodyPart, type PlayerAction, type PlayerAnim, type PlayerState } from "./PlayerState";
import { FORCE, forceAttack, forceScale } from "./Force";
import { SHARK_AIM_TURN, SHARK_CLIP, SHARK_FOOT, SHARK_SIDE_ANGLE, sharkContactTime, sharkFootAt } from "./SharkTiming";

/**
 * Fundamentos e golpes do futevôlei como funções puras: dado o jogador, a bola e o
 * contexto da jogada, decide a parte do corpo, o golpe e a velocidade da bola.
 * Não existe toque com as mãos: só pé, coxa, peito, ombro e cabeça.
 */
export type Fundamental = "saque" | "recepcao" | "levantada" | "passe_por_cima" | "ataque" | "pingo";

/** Qualidade do tempo do toque. */
export type TimingGrade = "perfeito" | "bom" | "cedo" | "atrasado" | "fraco" | "forte";

export interface TouchContext {
  /** Quantos toques a dupla já deu ANTES deste (0, 1 ou 2). */
  teamTouches: number;
  /** Posição do parceiro (alvo da levantada). */
  partner: Vec3Like;
  /** Mira para os lados (−1 a 1 no eixo Z do mundo). */
  aimZ: number;
  /** Profundidade da mira (0 = perto da rede, 1 = fundo). */
  aimDepth: number;
  /** Qualidade do toque, de 0 (péssimo) a 1 (perfeito). */
  quality: number;
  /** 1 = erro normal, >1 = erra mais (dificuldade da IA). */
  errorScale: number;
  /** Ritmo da partida (altura das bolas); padrão: normal. */
  tempo?: Tempo;
  /** Shark attack: salto mortal com a bola alta (o corpo sai do chão junto com o golpe). */
  shark?: boolean;
  /** Toque/golpe pedido no botão (ombro, cabeça, chapa, peito); sem ele, sai pela altura da bola. */
  kind?: AttackKind | null;
  /** Força da barra (null/ausente = toque na medida, sem barra). */
  power?: number | null;
  rng: () => number;
}

export interface TouchResult {
  fundamental: Fundamental;
  part: BodyPart;
  anim: PlayerAnim;
  velocity: Vec3Like;
  spin: number;
  /** Nome do golpe para mostrar na tela (ex.: "Shark attack na diagonal"). */
  name: string;
  /** Alvo pretendido (antes do erro), usado por replays e pela IA. */
  target: Vec3Like;
}

/**
 * Preparo do golpe (s): mais curto quando a bola chega rápida, e nunca além do momento em que
 * ela desceria abaixo de ~30 cm (bola quase na areia: o toque é imediato).
 */
export function touchLead(ball: Vec3Like, ballVel: Vec3Like): number {
  const speed = Math.hypot(ballVel.x, ballVel.y, ballVel.z);
  let lead = TOUCH_LEAD * Math.max(0.45, Math.min(1, 8 / Math.max(1, speed)));
  const low = 0.3;
  if (ball.y <= low) return 0;
  const hit = predictAtHeight(ball, ballVel, low);
  if (hit) lead = Math.min(lead, hit.t);
  return lead;
}

/** Onde a bola vai estar no momento do contato (fim do preparo do golpe). */
export function contactPreview(ball: Vec3Like, ballVel: Vec3Like): Vec3Like {
  return positionAt(ball, ballVel, touchLead(ball, ballVel));
}

/** Altura dos pés do jogador daqui a t segundos (no ar ele continua subindo/caindo). */
export function bodyYAt(p: PlayerState, t: number): number {
  if (p.onGround) return p.y;
  return Math.max(0, p.y + p.vy * t - 0.5 * PHYSICS.gravity * t * t);
}

/**
 * A bola sai do ponto real do contato (a parte do corpo), um pouco diferente do previsto:
 * ajusta a velocidade para manter o mesmo ponto de queda e o mesmo tempo de voo.
 */
export function relaunchFrom(planned: Vec3Like, v: Vec3Like, actual: Vec3Like): Vec3Like {
  const land = predictAtHeight(planned, v, BALL.radius);
  if (!land || land.t < 0.2) return v;
  const target = { x: land.x, y: BALL.radius, z: land.z };
  const v2 = solveByTime(actual, target, land.t);
  // Só ataques (que cruzam a rede) precisam da checagem de altura sobre a rede.
  return Math.sign(actual.x) !== Math.sign(target.x) ? ensureNetClearance(actual, v2, target) : v2;
}

/** Shark: limites da bola no contato e distância que o corpo anda no último passo. */
export const SHARK = {
  /** Mais cedo (s antes do contato) que o golpe pode começar: o último passo do salto. */
  maxLead: (SHARK_FOOT[SHARK_FOOT.length - 1][0] - SHARK_CLIP.from) / SHARK_CLIP.speed,
  /** Mais tarde: com menos que isso o corpo não teria tempo de girar. */
  minLead: 0.3,
  /** Altura da bola no contato (m): o pé passa por ~1,9 a ~2,35 m (até 30 cm a mais com o "ímã"). */
  minH: 1.9,
  maxH: 2.6,
  /** Distância horizontal até a bola que o último passo cobre. */
  reach: 1.3,
  /** Só perto da rede (m). */
  maxNetDist: 3.4,
};

export interface SharkPlan {
  /** Segundos até o contato (o golpe começa agora). */
  lead: number;
  /** Onde a bola vai estar no contato. */
  at: Vec3Like;
}

/**
 * Dá para fazer o shark nesta bola? Procura o momento mais cedo em que a bola, já descendo perto da
 * rede no nosso lado, passa na altura do pé do salto mortal (com o salto começando agora).
 */
export function sharkWindow(p: PlayerState, ball: Vec3Like, vel: Vec3Like): SharkPlan | null {
  if (!p.onGround || p.locked || isBusy(p)) return null;
  const side = teamSide(p.team);
  for (let t = SHARK.maxLead; t >= SHARK.minLead - 1e-6; t -= 0.02) {
    const b = positionAt(ball, vel, t);
    if (vel.y - PHYSICS.gravity * t > 0.8) break; // ainda subindo (e antes disso também)
    if (b.y < SHARK.minH || b.y > SHARK.maxH) continue;
    if (Math.sign(b.x) !== side || Math.abs(b.x) > SHARK.maxNetDist) continue;
    if (Math.hypot(b.x - p.x, b.z - p.z) > SHARK.reach) continue;
    const [footH] = sharkFootAt(sharkContactTime(t, b.y));
    if (Math.abs(footH - b.y) > 0.3) continue;
    return { lead: t, at: b };
  }
  return null;
}

/**
 * A bola ainda vai entrar na janela do shark? (ATAQUE apertado cedo fica valendo até lá.)
 * Ela precisa estar alta, perto da rede no nosso lado e descer perto do jogador.
 */
export function sharkSoon(p: PlayerState, ball: Vec3Like, vel: Vec3Like): boolean {
  if (!p.onGround || p.locked || isBusy(p)) return false;
  const side = teamSide(p.team);
  for (let t = SHARK.maxLead; t <= SHARK.maxLead + 1.0; t += 0.03) {
    if (vel.y - PHYSICS.gravity * t > 0.8) continue; // ainda subindo
    const b = positionAt(ball, vel, t);
    if (b.y < SHARK.minH) return false; // passou da altura do pé: não dá mais
    if (b.y > SHARK.maxH) continue;
    if (Math.sign(b.x) !== side || Math.abs(b.x) > SHARK.maxNetDist) return false;
    return Math.hypot(b.x - p.x, b.z - p.z) <= SHARK.reach + 1.5;
  }
  return false;
}

/**
 * Onde o corpo fica e para onde olha no shark: de lado para a rede (ombro esquerdo para ela), virado
 * um pouco para o alvo; o giro para trás leva os pés para o lado da rede e a cabeça para longe dela.
 * O pé do contato fica na bola, à frente do corpo.
 */
export function sharkStance(at: Vec3Like, target: Vec3Like, lead: number, team: TeamId): { x: number; z: number; facing: number } {
  const toNet = Math.atan2(-teamSide(team), 0);
  const aim = Math.atan2(target.x - at.x, target.z - at.z) - toNet;
  const aimOff = Math.max(-1, Math.min(1, Math.atan2(Math.sin(aim), Math.cos(aim))));
  const facing = toNet + SHARK_SIDE_ANGLE + SHARK_AIM_TURN * aimOff;
  const [, ahead] = sharkFootAt(sharkContactTime(lead, at.y));
  return { x: at.x - Math.sin(facing) * ahead, z: at.z - Math.cos(facing) * ahead, facing };
}

/** Peitada: altura da bola em que o peito chega nela perto do alto do pulo. */
export const PEITADA_H = 2.3;
/** Ataque de ombro no pulo: o ombro fica um pouco acima do peito. */
export const OMBRADA_H = 2.4;

/**
 * Alturas da bola (acima dos pés) de cada golpe escolhido no botão: a chapa espera a bola descer até
 * o pé, o peito no chão até o peito; o cabeceio só sai com a bola acima disso (senão, golpe automático).
 */
export const KIND_HEIGHT = {
  chapaMax: 1.3, peitoGroundMax: 1.5, peitoAirMax: 1.55, ombroGroundMax: 1.62, ombroAirMax: 1.65, cabecaGround: 1.2, cabecaAir: 1.4,
};

/**
 * Parte do corpo do toque escolhido no botão, se a altura da bola (acima dos pés) permitir;
 * null = não dá (o toque sai pela altura da bola).
 */
export function chosenPart(kind: AttackKind | null | undefined, rel: number, airborne: boolean): BodyPart | null {
  switch (kind) {
    case "chapa": return !airborne && rel <= KIND_HEIGHT.chapaMax + 0.05 ? "pe" : null;
    case "peito": return rel >= 0.85 && rel <= 1.65 ? "peito" : null;
    case "ombro": return rel >= 0.95 && rel <= 1.8 ? "ombro" : null;
    case "cabeca": return rel >= (airborne ? KIND_HEIGHT.cabecaAir : KIND_HEIGHT.cabecaGround) ? "cabeca" : null;
    default: return null;
  }
}

/**
 * Botão PEITO no chão: pula sozinho para o peito chegar na bola perto do alto do pulo.
 * `now` = pular agora (senão, ainda é cedo: a bola desce até lá); `t` = segundos até a bola chegar na
 * altura do peito no pulo. null = não dá para pular nessa bola (longe ou já baixa): fica no chão e faz
 * a peitada se a bola descer até o peito.
 */
export function peitoJump(p: PlayerState, ball: Vec3Like, vel: Vec3Like, h = PEITADA_H): { now: boolean; t: number } | null {
  if (!p.onGround || p.locked || isBusy(p)) return null;
  const hit = predictAtHeight(ball, vel, h);
  if (!hit) return null;
  const apex = PLAYER.jumpVelocity / PHYSICS.gravity;
  const dist = Math.hypot(hit.x - p.x, hit.z - p.z);
  if (hit.t > apex + 0.02) return dist < 3 ? { now: false, t: hit.t } : null;
  if (hit.t < 0.22) return null;
  return dist < 1.2 ? { now: true, t: hit.t } : null;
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

/**
 * Nota do tempo do toque.
 *  - pressAge: quanto tempo antes do contato o botão foi apertado;
 *  - lateTime: há quanto tempo a bola já estava no alcance quando o botão foi apertado;
 *  - dist: distância horizontal da bola ao corpo no contato.
 */
export function gradeTiming(pressAge: number, lateTime: number, dist: number): { grade: TimingGrade; quality: number } {
  if (lateTime > 0.12) return { grade: "atrasado", quality: Math.max(0.15, 0.6 - (lateTime - 0.12) * 2.5) };
  if (pressAge > 0.24) return { grade: "cedo", quality: 0.5 };
  const closeness = 1 - Math.min(1, dist / PLAYER.reach);
  const quality = 0.62 + closeness * 0.38;
  return { grade: quality >= 0.82 ? "perfeito" : "bom", quality };
}

/** Erro de precisão (em metros) de cada parte do corpo. */
const PART_ERROR: Record<BodyPart, number> = { pe: 0.9, coxa: 0.6, peito: 0.35, ombro: 0.45, cabeca: 0.5 };

/** Ponto da quadra adversária para onde um ataque/pingo iria, sem erro. */
export function shotTarget(team: TeamId, kind: "attack" | "pingo", aimZ: number, depth: number): Vec3Like {
  const opp = -teamSide(team);
  const d = clamp(depth, 0, 1);
  const x = kind === "pingo" ? opp * (0.9 + d * 1.6) : opp * (2.8 + d * 5.2);
  const z = clamp(aimZ * 3.6, -COURT.halfWidth + 0.35, COURT.halfWidth - 0.35);
  return { x, y: 0, z };
}

export function planTouch(p: PlayerState, ball: Vec3Like, action: PlayerAction, ctx: TouchContext): TouchResult {
  const side = teamSide(p.team);
  const rel = Math.max(0, ball.y - p.y);
  // Recepção/levantada: a parte escolhida no botão, se a altura da bola permitir.
  let part = (action === "touch" ? chosenPart(ctx.kind, rel, !p.onGround) : null) ?? partForHeight(rel);
  const power = ctx.power ?? null;
  const noise = () => ctx.rng() * 2 - 1;
  const tempo = ctx.tempo ?? TEMPO.normal;
  // Toque perfeito erra ~4x menos que um toque atrasado.
  const qualityErr = lerp(2.2, 0.35, ctx.quality);
  const err = PART_ERROR[part] * ctx.errorScale * qualityErr;

  let fundamental: Fundamental;
  let target: Vec3Like;
  let velocity: Vec3Like;
  let spin = 0;
  let name: string;

  const attacking = (action === "attack" && rel > 0.9) || (action === "pingo" && rel > 0.6);
  if (attacking || ctx.teamTouches >= 2) {
    // Golpe para o outro lado.
    if (attacking && action === "pingo") {
      fundamental = "pingo";
      part = rel >= 1.6 ? "cabeca" : "pe";
      target = shotTarget(p.team, "pingo", ctx.aimZ, ctx.aimDepth);
      const aimed = withNoise(target, err * 0.6, noise);
      // Sobe só o suficiente para passar a rede e "morrer" logo depois dela.
      velocity = solveByApex(ball, aimed, Math.max(ball.y + 0.35, COURT.netHeight + 0.55));
      spin = 2;
      name = `Pingo${part === "cabeca" ? " de cabeça" : ""} ${direction(ball.z, target.z)}`;
    } else if (attacking) {
      fundamental = "ataque";
      // No chão: chapa (pé até ~1,3 m) ou cabeceio. Shark: salto mortal decidido antes (ctx.shark).
      // No ar (depois do pulo): peitada, ou cabeceio se a bola estiver na altura da cabeça.
      const airborne = !p.onGround && !ctx.shark;
      const auto: BodyPart = ctx.shark ? "pe" : airborne ? (rel >= 1.85 ? "cabeca" : "peito") : rel >= KIND_HEIGHT.chapaMax ? "cabeca" : "pe";
      // Golpe escolhido no botão, quando a altura da bola permite.
      const k = ctx.shark ? null : ctx.kind;
      part = k === "cabeca" && rel >= (airborne ? KIND_HEIGHT.cabecaAir : KIND_HEIGHT.cabecaGround) ? "cabeca"
        : k === "peito" ? "peito"
        : k === "ombro" && (airborne || rel >= 0.95) ? "ombro"
        : k === "chapa" && !airborne ? "pe"
        : auto;
      const shot = part === "cabeca" ? "Cabeceio" : part === "peito" ? "Peitada" : part === "ombro" ? "Ombrada" : ctx.shark ? "Shark attack" : "Chapa";
      const fa = power === null ? null : forceAttack(power);
      target = shotTarget(p.team, "attack", ctx.aimZ, ctx.aimDepth);
      // Força: fraco encurta, estourou leva a bola além do ponto mirado (pode sair pelo fundo).
      if (fa) target = { ...target, x: target.x - side * fa.extraDepth };
      const aimed = withNoise(target, err, noise);
      // Mais alto, perto da rede e bem executado = mais rápido.
      const nearNet = Math.abs(ball.x) < 3;
      // a peitada de perto da rede desce forte logo depois dela (menos que o pé do shark)
      let flight = part === "cabeca" ? (nearNet && rel > 1.7 ? 0.72 : 0.9) : part === "peito" || part === "ombro" ? (nearNet ? 0.62 : 0.85)
        : ctx.shark ? 0.66 : nearNet ? 0.78 : 0.95;
      flight *= lerp(1.2, 0.88, ctx.quality);
      if (fa) flight *= fa.flight;
      velocity = solveByTime(ball, aimed, flight);
      spin = 6;
      const deep = ctx.aimDepth > 0.7 ? " no fundo" : "";
      name = `${shot} ${direction(ball.z, target.z)}${deep}`;
    } else {
      fundamental = "passe_por_cima";
      target = { x: -side * (3 + ctx.rng() * 4), y: 0, z: clamp(ctx.aimZ * 3, -3.8, 3.8) };
      velocity = solveByApex(ball, withNoise(target, err, noise), Math.max(ball.y + 1.0, tempo.safe));
      name = "Bola de segurança";
    }
    velocity = ensureNetClearance(ball, velocity, target);
  } else if (ctx.teamTouches === 1) {
    // Segundo toque: levantada para o parceiro, perto da rede.
    fundamental = "levantada";
    target = { x: side * 1.1, y: 2.0, z: clamp(ctx.partner.z, -3.5, 3.5) };
    const f = withForce(ball, target, Math.max(ball.y + 1.2, tempo.set), power);
    target = f.target;
    velocity = solveByApex(ball, withNoise(target, err * 0.6, noise), f.apex);
    name = "Levantada";
  } else {
    // Primeiro toque: recepção/defesa, mandando a bola alta para o meio da própria quadra.
    fundamental = "recepcao";
    target = { x: side * 2.2, y: 1.2, z: clamp(ctx.partner.z * 0.6, -3.5, 3.5) };
    const f = withForce(ball, target, Math.max(ball.y + 1.4, tempo.reception), power);
    target = f.target;
    velocity = solveByApex(ball, withNoise(target, err, noise), f.apex);
    name = "Recepção";
  }

  if (fundamental === "levantada" || fundamental === "recepcao" || fundamental === "passe_por_cima") {
    name += ` de ${PART_NAME[part]}`;
  }
  return { fundamental, part, anim: animFor(part, fundamental, !!ctx.shark, !p.onGround), velocity, spin, name, target };
}

/** Saque: chute da bola parada na areia, por cima da rede, no fundo da quadra adversária. */
/** Onde o saque cai (m a partir da rede) para uma força 0..1. Acima de ~0.92 sai pelo fundo. */
export function serveDepth(power: number): number {
  return 1.6 + Math.max(0, Math.min(1, power)) * 8;
}

/** O arrasto do ar encurta o voo em ~8%: miramos um pouco além para a bola cair onde a barra indica. */
const SERVE_DRAG_COMP = 1 / 0.92;

/** Força do saque que cai no ponto mais seguro da quadra (a IA e o autoplay usam valores em volta disso). */
export const SERVE_POWER_SAFE = 0.55;

export function planServe(team: TeamId, ball: Vec3Like, aimZ: number, errorScale: number, rng: () => number, power?: number, tempo: Tempo = TEMPO.normal): TouchResult {
  const opp = -teamSide(team);
  const depth = power === undefined ? 5 + rng() * 2.8 : serveDepth(power) * SERVE_DRAG_COMP + (rng() * 2 - 1) * 0.35 * errorScale;
  const target = {
    x: opp * depth,
    y: 0,
    z: clamp(aimZ * 3.4 + (rng() * 2 - 1) * 0.8 * errorScale, -COURT.halfWidth + 0.3, COURT.halfWidth - 0.3),
  };
  const v = ensureNetClearance(ball, solveByApex(ball, target, tempo.serve + rng() * 0.8), target);
  return { fundamental: "saque", part: "pe", anim: "kick", velocity: v, spin: 3, name: "Saque", target };
}

const PART_NAME: Record<BodyPart, string> = { pe: "chapa", coxa: "coxa", peito: "peito", ombro: "ombro", cabeca: "cabeça" };

/**
 * Recepção/levantada com a barra de força: fraco = curta e baixa; estourou = longa e alta (a recepção
 * pode até passar a rede). O alvo anda na linha da bola até ele; a altura muda acima do ponto do toque.
 */
function withForce(ball: Vec3Like, target: Vec3Like, apex: number, power: number | null): { target: Vec3Like; apex: number } {
  if (power === null) return { target, apex };
  const f = forceScale(power);
  // estourou: além de longe, a bola vai para a frente (para a rede), mesmo tocada perto do alvo
  const push = power > FORCE.max ? 3.2 * Math.pow(Math.min(1, (power - FORCE.max) / (FORCE.cap - FORCE.max)), 1.4) : 0;
  const x = ball.x + (target.x - ball.x) * f.dist - Math.sign(target.x) * push;
  const z = ball.z + (target.z - ball.z) * Math.min(f.dist, 1.2);
  // passou da rede: a bola desce até a areia do outro lado
  const crossed = Math.sign(x) !== Math.sign(target.x);
  return { target: { x, y: crossed ? BALL.radius : target.y, z }, apex: ball.y + (apex - ball.y) * f.apex };
}

/** Paralela = a bola segue pelo mesmo lado da quadra; diagonal = cruza. */
function direction(fromZ: number, toZ: number): string {
  if (Math.abs(toZ) < 0.9) return "no meio";
  if (Math.abs(fromZ) < 0.9) return Math.sign(toZ) === Math.sign(fromZ || toZ) ? "na paralela" : "na diagonal";
  return Math.sign(fromZ) === Math.sign(toZ) ? "na paralela" : "na diagonal";
}

function animFor(part: BodyPart, f: Fundamental, shark: boolean, airborne: boolean): PlayerAnim {
  if ((f === "ataque" || f === "pingo") && part === "pe") return shark ? "shark" : "kick";
  if (f === "ataque" && part === "peito" && airborne) return "peitada";
  if (f === "ataque" && part === "ombro" && airborne) return "ombrada";
  return `touch_${part}` as PlayerAnim;
}

function withNoise(t: Vec3Like, err: number, noise: () => number): Vec3Like {
  return { x: t.x + noise() * err, y: t.y, z: t.z + noise() * err };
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

/**
 * Meia espessura do colisor da rede (caixa de 30 cm em Court.createNet) mais o raio da bola:
 * a bola encosta na rede quando o centro dela chega a essa distância do meio.
 */
const NET_FACE = 0.15 + BALL.radius;

/**
 * Garante que a trajetória passe por cima da rede; se não, aumenta o tempo de voo.
 * Confere o meio da rede (com folga) e as duas faces do colisor: uma bola batida de perto da rede,
 * ainda subindo, pode passar alta no meio e mesmo assim bater na face de cá.
 */
function ensureNetClearance(a: Vec3Like, v: Vec3Like, target: Vec3Like): Vec3Like {
  const g = PHYSICS.gravity;
  const clearance = COURT.netHeight + 0.25;
  const faceClear = COURT.netHeight + BALL.radius + 0.05;
  const s = Math.sign(a.x) || 1;
  let vel = v;
  for (let i = 0; i < 12; i++) {
    if (Math.abs(vel.x) < 1e-3 || Math.sign(vel.x) === s) return vel;
    const yAt = (x: number) => {
      const t = (x - a.x) / vel.x;
      return t <= 0 ? Infinity : a.y + vel.y * t - 0.5 * g * t * t;
    };
    if (yAt(0) >= clearance && yAt(s * NET_FACE) >= faceClear && yAt(-s * NET_FACE) >= faceClear) return vel;
    const tTotal = Math.abs((target.x - a.x) / vel.x);
    vel = solveByTime(a, target, tTotal * 1.12);
  }
  return vel;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
