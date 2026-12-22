import { COURT, teamSide, type TeamId } from "../config/court";
import { AI_LEVELS, BLOCK, PHYSICS, PLAYER, type Difficulty } from "../config/gameplay";
import { predictAtHeight, type Vec3Like } from "../ball/BallState";
import type { MatchRules } from "../match/MatchRules";
import type { PlayerCommand } from "../player/PlayerCommand";
import { isDown, type PlayerState } from "../player/PlayerState";
import { bodyYAt, contactPreview, PEITADA_H, SHARK, sharkWindow, touchLead } from "../player/Skills";

/**
 * IA simples de uma dupla. Produz PlayerCommand para cada jogador que ela controla
 * (o jogador humano, quando houver, é pulado). Também controla o seu parceiro.
 *
 * Estratégia:
 *  - prevê onde a bola vai chegar à altura de contato no nosso lado;
 *  - o jogador elegível mais próximo vai até lá; o outro se posiciona
 *    (perto da rede para levantar/atacar, ou no fundo para defender);
 *  - no 3º toque (ou com levantada boa) pula e ataca.
 */
export interface AiDecision {
  /** Mira para o ataque/saque (−1 a 1 em Z) e profundidade (0 a 1). */
  aimZ: number;
  aimDepth: number;
  /** Golpe escolhido: ataque forte ou pingo (bola curta). */
  kind: "attack" | "pingo";
}

/** Chance de a IA atacar de shark (ou de peitada) quando a levantada permite; o resto é chapa/cabeceio. */
const SHARK_CHANCE: Record<Difficulty, number> = { facil: 0.4, normal: 0.5, dificil: 0.55 };
const PEITADA_CHANCE: Record<Difficulty, number> = { facil: 0.2, normal: 0.25, dificil: 0.3 };
/** Peitada: até onde da rede a IA tenta (a altura do contato é PEITADA_H, em Skills). */
const PEITADA_NET = 1.8;

export class TeamAI {
  readonly level;
  private reactionTimer = 0;
  private lastTouchSeen: number | null = null;
  private serveTimer = 0;
  private willMiss = false;
  /** Altura (acima do pé) em que a IA quer tocar a bola desta vez: varia entre pé, coxa, peito e cabeça. */
  private touchHeight = 1.4;
  private lastChaser: number | null = null;
  readonly decisions = new Map<number, AiDecision>();
  /** Informação de depuração (quem vai na bola e onde). */
  debug: { chaser: number | null; px: number; pz: number; t: number } = { chaser: null, px: 0, pz: 0, t: 0 };

  /** Quem fica na rede para bloquear quando o adversário está com a bola. */
  private blockerId: number | null = null;
  /** Erro de tempo do bloqueio neste ataque (s); null = ainda não sorteado. */
  private blockErr: number | null = null;
  /** Golpe escolhido para este ataque (se a levantada permitir): shark, peitada ou o normal. */
  private attackStyle: "shark" | "peitada" | "normal" = "normal";
  /** No ataque no pulo perto da rede: de peito ou de ombro. */
  private airKind: "peito" | "ombro" = "peito";

  constructor(public team: TeamId, private difficulty: Difficulty, private rng: () => number) {
    this.level = AI_LEVELS[difficulty];
  }

  /** Erro de precisão aplicado nos toques da IA. */
  get errorScale(): number {
    return this.level.error;
  }

  update(
    dt: number,
    players: PlayerState[],
    humanId: number | null,
    ball: Vec3Like,
    ballVel: Vec3Like,
    rules: MatchRules,
    opponents: PlayerState[],
    out: Map<number, PlayerCommand>,
  ): void {
    const side = teamSide(this.team);
    const mine = players.filter((p) => p.team === this.team);

    // Atraso de reação depois de cada toque (simula "ler a jogada")
    if (rules.lastToucher !== this.lastTouchSeen) {
      this.lastTouchSeen = rules.lastToucher;
      this.reactionTimer = rules.touchTeam === this.team ? 0.05 : this.level.reaction;
      this.willMiss = this.rng() < this.level.miss;
      this.touchHeight = this.pickTouchHeight(rules.touchTeam === this.team ? rules.touches : 0);
      this.blockErr = null;
      const r = this.rng();
      this.attackStyle = r < SHARK_CHANCE[this.difficulty] ? "shark"
        : r < SHARK_CHANCE[this.difficulty] + PEITADA_CHANCE[this.difficulty] ? "peitada" : "normal";
      this.airKind = this.rng() < 0.5 ? "ombro" : "peito";
    }
    this.reactionTimer -= dt;

    for (const p of mine) {
      if (p.id === humanId) continue;
      const cmd = out.get(p.id)!;
      cmd.moveX = cmd.moveZ = 0;
      cmd.jump = cmd.touch = cmd.attack = cmd.pingo = false;
      cmd.kind = null; cmd.power = null; cmd.charging = null;
    }

    if (rules.phase === "saque") {
      this.handleServe(dt, mine, humanId, rules, out, opponents);
      return;
    }
    if (rules.phase !== "jogo") {
      for (const p of mine) if (p.id !== humanId) this.moveTo(p, out.get(p.id)!, side * 4.5, p.slot === 0 ? -2 : 2, 0.6);
      return;
    }

    // Para onde a bola vai?
    const contactH = 1.0;
    const pred = predictAtHeight(ball, ballVel, contactH);
    const comingToUs = pred !== null && Math.sign(pred.x) === side && Math.abs(pred.x) < COURT.halfLength + 3.5;
    const ballOnOurSide = Math.sign(ball.x) === side;

    // Quem vai na bola: elegível (não tocou por último) e mais próximo do ponto previsto.
    // Mantém o mesmo jogador indo na bola, a menos que o outro esteja bem mais perto (evita "ping-pong").
    let chaser: PlayerState | null = null;
    if (comingToUs && pred) {
      let best = Infinity;
      for (const p of mine) {
        if (!rules.canTouch(p.id, this.team) || isDown(p)) continue;
        const d = Math.hypot(p.x - pred.x, p.z - pred.z) - (p.id === this.lastChaser ? 0.7 : 0);
        if (d < best) { best = d; chaser = p; }
      }
    }
    this.lastChaser = chaser?.id ?? null;
    if (ballOnOurSide || comingToUs) this.blockerId = null;

    this.debug = { chaser: chaser?.id ?? null, px: pred?.x ?? 0, pz: pred?.z ?? 0, t: pred?.t ?? 0 };
    for (const p of mine) {
      if (p.id === humanId) continue;
      const cmd = out.get(p.id)!;
      if (p === chaser && pred) {
        if (this.reactionTimer > 0) continue;
        // Fica um pouco "atrás" da bola, de frente para a rede
        const touches = rules.touchesBefore(this.team);
        const willAttack = touches >= 2;
        // Na chapa o pé encontra a bola ~0,9 m à frente do corpo: fica mais afastado.
        const standX = pred.x + side * (!willAttack && this.touchHeight < 0.8 ? 0.8 : 0.25);
        if (willAttack && this.attackStyle === "shark" && this.trySharkAttack(p, cmd, ball, ballVel, opponents)) continue;
        if (willAttack && this.attackStyle === "peitada" && this.tryPeitadaJump(p, cmd, ball, ballVel)) continue;
        this.moveTo(p, cmd, standX, pred.z, 0.15);

        // Decide pelo ponto onde a bola vai estar no contato (o golpe começa antes dela chegar).
        const at = contactPreview(ball, ballVel);
        const rel = at.y - bodyYAt(p, touchLead(ball, ballVel));
        const dist = Math.hypot(at.x - p.x, at.z - p.z);
        // Toca quando a bola desce até uma boa altura dentro do alcance
        // Ataque de pé no chão: chapa (pé até ~0,9 m); o shark é decidido antes, em trySharkAttack.
        const maxRel = willAttack ? (p.onGround ? 1.15 : 1.5) : this.touchHeight + 0.12;
        const good = dist < PLAYER.reach * 0.95 && ballVel.y < 1.5 && rel < maxRel && rel > 0.15;
        if (good && p.cooldown <= 0) {
          if (this.willMiss) continue; // erro ocasional: deixa a bola passar
          if (willAttack && rel > 0.9) {
            const d = this.chooseAim(opponents);
            this.decisions.set(p.id, d);
            if (d.kind === "pingo") cmd.pingo = true;
            else {
              cmd.attack = true;
              // no pulo (peitada): às vezes de ombro
              if (!p.onGround && this.attackStyle === "peitada") cmd.kind = this.airKind;
            }
          } else {
            this.decisions.set(p.id, { aimZ: (this.rng() * 2 - 1) * 0.6, aimDepth: 0.6, kind: "attack" });
            cmd.touch = true;
          }
        }
      } else {
        // Posicionamento de apoio
        const touches = rules.touchesBefore(this.team);
        if (ballOnOurSide || comingToUs) {
          if (touches >= 1 && rules.lastToucher !== p.id) {
            // Vai para perto da rede para receber a levantada/atacar
            this.moveTo(p, cmd, side * 1.6, clampZ(p.z, 2.8), 0.3);
          } else {
            this.moveTo(p, cmd, side * 3.2, p.slot === 0 ? -1.8 : 1.8, 0.4);
          }
        } else {
          this.defend(p, cmd, mine, ball, ballVel, rules);
        }
      }
    }
  }

  /**
   * Defesa como no futevôlei de alto nível: um colado na rede para bloquear (acompanha o atacante)
   * e o outro no fundo, cobrindo a diagonal.
   */
  private defend(p: PlayerState, cmd: PlayerCommand, mine: PlayerState[], ball: Vec3Like, v: Vec3Like, rules: MatchRules): void {
    const side = teamSide(this.team);
    // Onde o adversário deve atacar: a bola descendo a ~2,3 m no lado dele.
    const hit = v.y < 0.5 ? predictAtHeight(ball, v, 2.3) : null;
    const hitOpp = hit && Math.sign(hit.x) === -side ? hit : null;
    const atkZ = clampZ(hitOpp ? hitOpp.z : ball.z, 3.2);
    const up = mine.filter((q) => !isDown(q));
    if (up.length < 2) {
      // Sozinho (o parceiro está na areia): fica no meio-fundo.
      this.moveTo(p, cmd, side * 4.2, atkZ * 0.3, 0.4);
      return;
    }
    // O mais perto da rede vai bloquear (com folga para o mesmo não ficar trocando).
    const score = (q: PlayerState) => Math.abs(q.x) - (q.id === this.blockerId ? 1.0 : 0);
    const net = score(up[0]) <= score(up[1]) ? up[0] : up[1];
    this.blockerId = net.id;
    if (p.id === net.id) {
      this.moveTo(p, cmd, side * 0.75, atkZ, 0.25);
      this.planBlockJump(p, cmd, rules, hitOpp);
    } else {
      this.moveTo(p, cmd, side * 4.9, clampZ(-atkZ * 0.5, 2.3), 0.4);
    }
  }

  /** Pula junto com o atacante: o ápice do pulo coincide com a bola chegando na rede. */
  private planBlockJump(p: PlayerState, cmd: PlayerCommand, rules: MatchRules, hit: { t: number; x: number; z: number } | null): void {
    if (!p.onGround || !hit) return;
    // O ataque costuma ser o 3º toque do adversário.
    if (rules.touchTeam === this.team || rules.touchTeam === null || rules.touches < 2) return;
    if (Math.abs(hit.x) > 2.6 || Math.abs(hit.z - p.z) > 1.4 || Math.abs(p.x) > 1.3) return;
    if (this.blockErr === null) {
      // Às vezes erra o tempo do bloqueio (pula cedo ou tarde demais).
      this.blockErr = this.rng() < BLOCK.aiSuccess[this.difficulty] ? 0 : (this.rng() < 0.5 ? -1 : 1) * (0.2 + this.rng() * 0.15);
    }
    const apex = PLAYER.jumpVelocity / PHYSICS.gravity;
    // A bola leva ~0,1 s do pé do atacante até a rede: pula um pouco antes do contato dele.
    if (hit.t <= apex - 0.08 + this.blockErr) cmd.jump = true;
  }

  /**
   * Peitada: fica embaixo de onde a bola passa a ~2,3 m perto da rede e pula para o peito chegar nela
   * perto do alto do pulo. Depois do pulo o ataque sai pelo toque normal (no ar = peitada).
   * Retorna false quando a bola não serve (longe da rede ou já baixa): aí é chapa ou cabeceio.
   */
  private tryPeitadaJump(p: PlayerState, cmd: PlayerCommand, ball: Vec3Like, v: Vec3Like): boolean {
    if (!p.onGround) return false;
    const side = teamSide(this.team);
    const high = predictAtHeight(ball, v, PEITADA_H);
    const apex = PLAYER.jumpVelocity / PHYSICS.gravity;
    if (!high || high.t < apex - 0.14 || Math.sign(high.x) !== side || Math.abs(high.x) > PEITADA_NET) return false;
    // o peito encontra a bola um pouco à frente do corpo, de frente para a rede
    const nx = high.x + side * 0.28;
    this.moveTo(p, cmd, nx, high.z, 0.1);
    if (this.reactionTimer > 0 || p.cooldown > 0 || this.willMiss) return true;
    if (high.t <= apex + 0.02 && Math.hypot(nx - p.x, high.z - p.z) < 0.45) cmd.jump = true;
    return true;
  }

  /**
   * Shark: fica embaixo de onde a bola desce a ~2,2 m perto da rede e começa o salto mortal quando
   * ela entra na janela do golpe. Retorna false quando a bola não serve (baixa ou longe da rede):
   * aí o ataque é de chapa ou cabeça.
   */
  private trySharkAttack(p: PlayerState, cmd: PlayerCommand, ball: Vec3Like, v: Vec3Like, opponents: PlayerState[]): boolean {
    const side = teamSide(this.team);
    const high = predictAtHeight(ball, v, 2.2);
    if (!high || high.t < SHARK.minLead || Math.sign(high.x) !== side || Math.abs(high.x) > SHARK.maxNetDist) return false;
    // de lado para a rede, com o pé à frente: o corpo fica um pouco mais longe da rede que a bola
    const nx = high.x + side * 0.3;
    this.moveTo(p, cmd, nx, high.z, 0.12);
    if (this.reactionTimer > 0 || p.cooldown > 0 || this.willMiss) return true;
    if (!sharkWindow(p, ball, v)) return true;
    const d = this.chooseAim(opponents);
    if (d.kind === "pingo") { this.attackStyle = "normal"; return false; }
    this.decisions.set(p.id, d);
    cmd.attack = true;
    return true;
  }

  /**
   * Parte do corpo preferida no próximo toque, como altura de contato:
   * na recepção o peito é o mais comum; na levantada, cabeça e peito.
   */
  private pickTouchHeight(touchesBefore: number): number {
    const r = this.rng();
    // Alturas em que cada parte do corpo encontra a bola nas animações (peito, coxa, pé, cabeça).
    if (touchesBefore === 0) return r < 0.55 ? 1.3 : r < 0.75 ? 0.98 : r < 0.9 ? 0.68 : 1.72;
    return r < 0.4 ? 1.75 : r < 0.85 ? 1.3 : 0.68;
  }

  /** Mira longe do defensor mais próximo. */
  private chooseAim(opponents: PlayerState[]): AiDecision {
    const opp = opponents.filter((o) => o.team !== this.team);
    const candidates = [-0.85, -0.4, 0, 0.4, 0.85];
    let best = 0, bestScore = -Infinity;
    for (const c of candidates) {
      const z = c * 3.6;
      const score = Math.min(...opp.map((o) => Math.abs(o.z - z))) + this.rng() * 1.2;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    // Defensores perto da rede: bola no fundo. Defensores no fundo: pingo curto às vezes.
    const avgX = opp.reduce((a, o) => a + Math.abs(o.x), 0) / Math.max(1, opp.length);
    // Um na rede e outro no fundo: às vezes o pingo por cima do bloqueio, no buraco entre os dois.
    const atNet = opp.filter((o) => Math.abs(o.x) < 1.8).length, deepN = opp.filter((o) => Math.abs(o.x) > 3.5).length;
    if (atNet === 1 && deepN === 1 && this.rng() < 0.3) return { aimZ: best, aimDepth: 0.45 + this.rng() * 0.4, kind: "pingo" };
    if (avgX > 4.2 && this.rng() < 0.45) return { aimZ: best, aimDepth: this.rng() * 0.5, kind: "pingo" };
    const deep = avgX < 5;
    return { aimZ: best, aimDepth: deep ? 0.8 + this.rng() * 0.2 : 0.15 + this.rng() * 0.45, kind: "attack" };
  }

  private handleServe(dt: number, mine: PlayerState[], humanId: number | null, rules: MatchRules,
    out: Map<number, PlayerCommand>, opponents: PlayerState[]): void {
    const side = teamSide(this.team);
    if (rules.servingTeam === this.team) {
      const server = mine.find((p) => p.slot === rules.server[this.team])!;
      if (server.id !== humanId) {
        this.serveTimer += dt;
        if (this.serveTimer > 1.3) {
          this.serveTimer = 0;
          this.decisions.set(server.id, this.chooseAim(opponents));
          out.get(server.id)!.touch = true;
        }
      }
    } else {
      this.serveTimer = 0;
    }
    for (const p of mine) {
      if (p.id === humanId || p.locked) continue;
      this.moveTo(p, out.get(p.id)!, side * 4.8, p.slot === 0 ? -2 : 2, 0.3);
    }
  }

  private moveTo(p: PlayerState, cmd: PlayerCommand, x: number, z: number, tolerance: number): void {
    const dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < tolerance) return;
    const s = Math.min(1, d / 0.6) * this.level.speed;
    cmd.moveX = (dx / d) * s;
    cmd.moveZ = (dz / d) * s;
  }
}

const clampZ = (z: number, m: number) => Math.max(-m, Math.min(m, z));
