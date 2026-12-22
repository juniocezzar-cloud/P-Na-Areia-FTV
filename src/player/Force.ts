import type { TimingGrade } from "./Skills";

/**
 * Barra de força dos botões de toque/golpe: segura o botão e a barra sobe; solta no verde.
 *  - FRACO (abaixo do verde): a bola sai baixa e curta;
 *  - BOM (verde, 39% a 81%): toque na medida (no meio do verde = perfeito);
 *  - ESTOURA (acima do verde): a bola sai alta e longa demais (pode passar a rede ou sair).
 * Se a bola chegar com o botão ainda apertado, o toque sai com a força daquele momento.
 */
export const FORCE = {
  /** Início e fim do verde. */
  min: 0.39,
  max: 0.81,
  /** Força ideal (meio do verde). */
  best: 0.6,
  /** A barra para de subir aqui (estourou de vez). */
  cap: 1.2,
  /** Quanto a barra sobe por segundo de botão apertado: ~0,35 s até o verde, ~0,75 s até o fim dele. */
  rate: 1.1,
};

export type ForceZone = "fraco" | "bom" | "estoura";

/** Força depois de `held` segundos com o botão apertado. */
export function forceFromHold(held: number): number {
  return Math.min(FORCE.cap, Math.max(0, held) * FORCE.rate);
}

export function forceZone(p: number): ForceZone {
  return p < FORCE.min ? "fraco" : p > FORCE.max ? "estoura" : "bom";
}

/** Nota e qualidade (0 a 1, usada na precisão) de uma força. */
export function forceGrade(p: number): { grade: TimingGrade; quality: number } {
  if (p < FORCE.min) return { grade: "fraco", quality: 0.4 + 0.3 * (p / FORCE.min) };
  if (p > FORCE.max) return { grade: "forte", quality: Math.max(0.3, 0.7 - (p - FORCE.max) * 1.2) };
  // 1 no meio do verde, 0 nas pontas
  const c = 1 - Math.abs(p - FORCE.best) / (FORCE.max - FORCE.best);
  const quality = 0.78 + 0.22 * Math.max(0, c);
  return { grade: quality >= 0.9 ? "perfeito" : "bom", quality };
}

/**
 * Quanto a bola anda e sobe em relação ao toque ideal (1 = na medida).
 * dist multiplica a distância até o alvo; apex multiplica quanto ela sobe acima do ponto do toque.
 */
export function forceScale(p: number): { dist: number; apex: number } {
  if (p < FORCE.min) {
    const t = p / FORCE.min;
    return { dist: lerp(0.4, 0.88, t), apex: lerp(0.5, 0.9, t) };
  }
  if (p <= FORCE.max) {
    const t = (p - FORCE.min) / (FORCE.max - FORCE.min);
    return { dist: lerp(0.92, 1.08, t), apex: lerp(0.93, 1.07, t) };
  }
  const t = (p - FORCE.max) / (FORCE.cap - FORCE.max);
  return { dist: lerp(1.1, 1.85, t), apex: lerp(1.1, 1.5, t) };
}

/**
 * Ataque: força muda a velocidade (tempo de voo) e quanto a bola vai além do ponto mirado.
 * Fraco = bola lenta e mais curta (fácil de defender); estourou = sai rápida e longa (pode sair pelo fundo).
 */
export function forceAttack(p: number): { flight: number; extraDepth: number } {
  if (p < FORCE.min) {
    const t = p / FORCE.min;
    return { flight: lerp(1.5, 1.1, t), extraDepth: lerp(-2.2, -0.4, t) };
  }
  if (p <= FORCE.max) {
    const t = (p - FORCE.min) / (FORCE.max - FORCE.min);
    return { flight: lerp(1.06, 0.95, t), extraDepth: lerp(-0.3, 0.3, t) };
  }
  const t = (p - FORCE.max) / (FORCE.cap - FORCE.max);
  return { flight: lerp(0.93, 0.85, t), extraDepth: lerp(0.8, 4.8, t) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
