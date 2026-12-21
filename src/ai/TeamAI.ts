import { COURT, teamSide, type TeamId } from "../config/court";
import { AI_LEVELS, PLAYER, type Difficulty } from "../config/gameplay";
import { positionAt, predictAtHeight, type Vec3Like } from "../ball/BallState";
import type { MatchRules } from "../match/MatchRules";
import type { PlayerCommand } from "../player/PlayerCommand";
import type { PlayerState } from "../player/PlayerState";
import { bodyYAt, contactPreview, touchLead } from "../player/Skills";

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

  constructor(public team: TeamId, difficulty: Difficulty, private rng: () => number) {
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
    }
    this.reactionTimer -= dt;

    for (const p of mine) {
      if (p.id === humanId) continue;
      const cmd = out.get(p.id)!;
      cmd.moveX = cmd.moveZ = 0;
      cmd.jump = cmd.touch = cmd.attack = cmd.pingo = false;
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
        if (!rules.canTouch(p.id, this.team)) continue;
        const d = Math.hypot(p.x - pred.x, p.z - pred.z) - (p.id === this.lastChaser ? 0.7 : 0);
        if (d < best) { best = d; chaser = p; }
      }
    }
    this.lastChaser = chaser?.id ?? null;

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
        if (willAttack) this.planAttackJump(p, cmd, ball, ballVel);
        this.moveTo(p, cmd, standX, pred.z, 0.15);

        // Decide pelo ponto onde a bola vai estar no contato (o golpe começa antes dela chegar).
        const at = contactPreview(ball, ballVel);
        const rel = at.y - bodyYAt(p, touchLead(ball, ballVel));
        const dist = Math.hypot(at.x - p.x, at.z - p.z);
        // Toca quando a bola desce até uma boa altura dentro do alcance
        // Ataque de pé: chapa no chão (pé até ~0,9 m) ou shark no ar (pé ~1 m acima do corpo no salto).
        const maxRel = willAttack ? (p.onGround ? 1.15 : 1.5) : this.touchHeight + 0.12;
        const good = dist < PLAYER.reach * 0.95 && ballVel.y < 1.5 && rel < maxRel && rel > 0.15;
        if (good && p.cooldown <= 0) {
          if (this.willMiss) continue; // erro ocasional: deixa a bola passar
          if (willAttack && rel > 0.9) {
            const d = this.chooseAim(opponents);
            this.decisions.set(p.id, d);
            if (d.kind === "pingo") cmd.pingo = true;
            else cmd.attack = true;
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
          // Defesa: cada um cobre metade da quadra
          this.moveTo(p, cmd, side * 4.6, p.slot === 0 ? -2.1 : 2.1, 0.4);
        }
      }
    }
  }

  /** Pula no tempo certo para cabecear a levantada perto do ápice do pulo. */
  private planAttackJump(p: PlayerState, cmd: PlayerCommand, ball: Vec3Like, v: Vec3Like): void {
    if (!p.onGround || v.y > 0.5) return;
    const hit = predictAtHeight(ball, v, 2.45);
    if (!hit) return;
    const apexTime = PLAYER.jumpVelocity / 9.81;
    const at = positionAt(ball, v, hit.t);
    const dist = Math.hypot(at.x - p.x, at.z - p.z);
    if (hit.t < apexTime + 0.05 && hit.t > apexTime - 0.12 && dist < 1.2) cmd.jump = true;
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
