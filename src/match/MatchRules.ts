import { COURT, isInsideCourt, otherTeam, teamSide, type TeamId } from "../config/court";
import { BALL } from "../config/gameplay";
import { Emitter } from "../core/Events";

/**
 * Regras da partida — lógica pura, sem nada de 3D.
 * No multiplayer, só o "dono" da sala (host/servidor) roda isto e
 * envia o MatchSnapshot para os outros.
 *
 * Regras implementadas:
 *  - pontos corridos (toda jogada vale ponto);
 *  - até 3 toques por dupla; o mesmo jogador não pode tocar duas vezes seguidas;
 *  - quem ganha o ponto saca; ao recuperar o saque, a dupla alterna o sacador;
 *  - bola na areia dentro da quadra = ponto de quem atacou; fora = ponto do outro lado;
 *  - bola que passa por baixo da rede ou por fora das antenas = falta;
 *  - set de 12 ou 18 pontos, com 2 de vantagem; partida de 1 set ou melhor de 3.
 */
export type MatchPhase = "aguardando" | "saque" | "jogo" | "ponto" | "fim";

export type FaultReason =
  | "dentro" | "fora" | "quatro_toques" | "dois_toques" | "por_baixo" | "antena" | "lado_proprio";

export const FAULT_TEXT: Record<FaultReason, string> = {
  dentro: "Na areia!",
  fora: "Fora!",
  quatro_toques: "4 toques!",
  dois_toques: "Dois toques seguidos!",
  por_baixo: "Por baixo da rede!",
  antena: "Fora da antena!",
  lado_proprio: "Caiu do próprio lado!",
};

export interface MatchSnapshot {
  phase: MatchPhase;
  score: [number, number];
  target: number;
  sets: [number, number];
  setsToWin: number;
  servingTeam: TeamId;
  server: [0 | 1, 0 | 1];
  touches: number;
  touchTeam: TeamId | null;
  lastToucher: number | null;
  winner: TeamId | null;
}

export interface MatchEvents extends Record<string, unknown> {
  serveReady: { team: TeamId; slot: 0 | 1 };
  served: { team: TeamId };
  touch: { playerId: number; team: TeamId; count: number };
  point: { winner: TeamId; reason: FaultReason; score: [number, number] };
  setOver: { winner: TeamId; sets: [number, number]; score: [number, number] };
  gameOver: { winner: TeamId; score: [number, number] };
}

export class MatchRules {
  readonly events = new Emitter<MatchEvents>();
  phase: MatchPhase = "aguardando";
  score: [number, number] = [0, 0];
  target = 18;
  /** Sets ganhos por dupla e quantos são precisos para vencer (1 = set único, 2 = melhor de 3). */
  sets: [number, number] = [0, 0];
  setsToWin = 1;
  private setEnded = false;
  servingTeam: TeamId = 0;
  server: [0 | 1, 0 | 1] = [0, 0];
  touches = 0;
  touchTeam: TeamId | null = null;
  lastToucher: number | null = null;
  winner: TeamId | null = null;
  private timer = 0;
  private lastBallX = 0;

  start(target: number, firstServer: TeamId = 0, bestOf: 1 | 3 = 1): void {
    this.target = target;
    this.setsToWin = bestOf === 3 ? 2 : 1;
    this.sets = [0, 0];
    this.setEnded = false;
    this.score = [0, 0];
    this.servingTeam = firstServer;
    this.server = [0, 0];
    this.winner = null;
    this.prepareServe();
  }

  /** Lado (time) em que a bola está agora. */
  static sideOf(x: number): TeamId {
    return x < 0 ? 0 : 1;
  }

  private prepareServe(): void {
    this.phase = "saque";
    this.touches = 0;
    this.touchTeam = null;
    this.lastToucher = null;
    this.events.emit("serveReady", { team: this.servingTeam, slot: this.server[this.servingTeam] });
  }

  /** O sacador chutou a bola. */
  onServe(playerId: number, ballX: number): void {
    if (this.phase !== "saque") return;
    this.phase = "jogo";
    this.touches = 1;
    this.touchTeam = this.servingTeam;
    this.lastToucher = playerId;
    this.lastBallX = ballX;
    this.events.emit("served", { team: this.servingTeam });
  }

  /** Pode este jogador tocar agora sem cometer falta? (usado pela IA e pela troca automática) */
  canTouch(playerId: number, team: TeamId): boolean {
    if (this.phase !== "jogo") return false;
    if (this.touchTeam !== team) return true;
    return this.lastToucher !== playerId && this.touches < 3;
  }

  /** Quantos toques a dupla já deu antes de um toque dela agora. */
  touchesBefore(team: TeamId): number {
    return this.touchTeam === team ? this.touches : 0;
  }

  /** Registra um toque. Se for ilegal, marca o ponto para o adversário. */
  onTouch(playerId: number, team: TeamId): boolean {
    if (this.phase !== "jogo") return false;
    if (this.touchTeam === team) {
      if (this.lastToucher === playerId) { this.award(otherTeam(team), "dois_toques"); return false; }
      this.touches++;
      if (this.touches > 3) { this.award(otherTeam(team), "quatro_toques"); return false; }
    } else {
      this.touchTeam = team;
      this.touches = 1;
    }
    this.lastToucher = playerId;
    this.events.emit("touch", { playerId, team, count: this.touches });
    return true;
  }

  /** Atualização por quadro: passagem pela rede e bola na areia. */
  update(dt: number, ball: { x: number; y: number; z: number }, ballVy: number): void {
    if (this.phase === "ponto") {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.winner !== null) { this.phase = "fim"; this.events.emit("gameOver", { winner: this.winner, score: [...this.score] }); }
        else {
          if (this.setEnded) { this.setEnded = false; this.score = [0, 0]; }
          this.prepareServe();
        }
      }
      return;
    }
    if (this.phase !== "jogo") return;

    // Passou pela rede?
    if (Math.sign(ball.x) !== Math.sign(this.lastBallX) && ball.x !== 0 && this.lastBallX !== 0) {
      const bottom = COURT.netHeight - COURT.netBandHeight;
      const from = MatchRules.sideOf(this.lastBallX);
      if (ball.y < bottom) { this.award(otherTeam(from), "por_baixo"); return; }
      if (Math.abs(ball.z) > COURT.halfWidth) { this.award(otherTeam(from), "antena"); return; }
    }
    this.lastBallX = ball.x;

    // Tocou a areia?
    if (ball.y <= BALL.radius + 0.03 && ballVy <= 0.5) {
      const landedSide = MatchRules.sideOf(ball.x);
      const lastTeam = this.touchTeam ?? this.servingTeam;
      if (isInsideCourt(ball.x, ball.z, BALL.radius)) {
        // Caiu dentro: ponto para quem NÃO é dono daquele lado.
        const reason: FaultReason = landedSide === lastTeam ? "lado_proprio" : "dentro";
        this.award(otherTeam(landedSide), reason);
      } else {
        // Fora: ponto contra quem tocou por último.
        this.award(otherTeam(lastTeam), "fora");
      }
    }
  }

  private award(winner: TeamId, reason: FaultReason): void {
    if (this.phase !== "jogo") return;
    this.score[winner]++;
    if (winner !== this.servingTeam) {
      // Recuperou o saque: alterna o sacador da dupla.
      this.server[winner] = (this.server[winner] === 0 ? 1 : 0);
      this.servingTeam = winner;
    }
    const [a, b] = this.score;
    const lead = Math.abs(a - b);
    this.phase = "ponto";
    this.timer = 2.2;
    this.events.emit("point", { winner, reason, score: [...this.score] });
    if (Math.max(a, b) >= this.target && lead >= 2) {
      const setWinner: TeamId = a > b ? 0 : 1;
      this.sets[setWinner]++;
      if (this.sets[setWinner] >= this.setsToWin) this.winner = setWinner;
      else {
        this.setEnded = true;
        this.timer = 3.2;
        this.events.emit("setOver", { winner: setWinner, sets: [...this.sets], score: [...this.score] });
      }
    }
  }

  /** Lado de saque: posição do sacador atrás da linha de fundo. */
  serverSpot(team: TeamId): { x: number; z: number } {
    const side = teamSide(team);
    const z = this.server[team] === 0 ? -1.5 : 1.5;
    return { x: side * (COURT.halfLength + 0.6), z };
  }

  snapshot(): MatchSnapshot {
    return {
      phase: this.phase, score: [...this.score], target: this.target,
      sets: [...this.sets], setsToWin: this.setsToWin, servingTeam: this.servingTeam,
      server: [...this.server], touches: this.touches, touchTeam: this.touchTeam,
      lastToucher: this.lastToucher, winner: this.winner,
    };
  }
}
