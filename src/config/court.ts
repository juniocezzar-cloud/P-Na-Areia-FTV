/**
 * Medidas oficiais da quadra de futevôlei (em metros).
 * Eixos: X = comprimento (rede em x = 0), Z = largura, Y = altura.
 * Time A joga em x < 0, Time B em x > 0.
 */
export const COURT = {
  length: 18,
  width: 9,
  halfLength: 9,
  halfWidth: 4.5,
  netHeight: 2.2,
  /** Altura da faixa da rede (a rede é uma faixa de 1 m abaixo da borda superior). */
  netBandHeight: 1.0,
  /** Largura da rede, incluindo o que passa das linhas laterais. */
  netWidth: 9.5,
  postHeight: 2.6,
  postOffset: 0.6,
  lineWidth: 0.05,
  /** Área de areia ao redor da quadra. */
  sandWidth: 80,
  sandDepth: 60,
} as const;

/** Lado do time: -1 para o Time A (x < 0), +1 para o Time B (x > 0). */
export type TeamId = 0 | 1;
export const teamSide = (team: TeamId): -1 | 1 => (team === 0 ? -1 : 1);
export const otherTeam = (team: TeamId): TeamId => (team === 0 ? 1 : 0);

/** A bola está dentro da quadra? Linhas contam como dentro. */
export function isInsideCourt(x: number, z: number, ballRadius = 0): boolean {
  return Math.abs(x) <= COURT.halfLength + ballRadius && Math.abs(z) <= COURT.halfWidth + ballRadius;
}
