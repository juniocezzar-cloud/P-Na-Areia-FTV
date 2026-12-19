import { BALL, PHYSICS } from "../config/gameplay";

/** Estado da bola como dados puros (serializável para rede). */
export interface BallSnapshot {
  p: [number, number, number];
  v: [number, number, number];
  held: boolean;
}

export interface Vec3Like { x: number; y: number; z: number }

/**
 * Previsão balística (sem arrasto): quando a bola, descendo, passa pela altura `h`.
 * Retorna o tempo e o ponto, ou null se nunca chegar.
 */
export function predictAtHeight(p: Vec3Like, v: Vec3Like, h: number): { t: number; x: number; z: number } | null {
  const g = PHYSICS.gravity;
  // y(t) = p.y + v.y t - g t²/2 = h  ->  (g/2) t² - v.y t + (h - p.y) = 0
  const a = g / 2, b = -v.y, c = h - p.y;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b + Math.sqrt(disc)) / (2 * a); // raiz maior = descendo
  if (t < 0) return null;
  return { t, x: p.x + v.x * t, z: p.z + v.z * t };
}

/** Posição da bola daqui a `t` segundos (sem arrasto). */
export function positionAt(p: Vec3Like, v: Vec3Like, t: number): Vec3Like {
  return { x: p.x + v.x * t, y: p.y + v.y * t - (PHYSICS.gravity * t * t) / 2, z: p.z + v.z * t };
}

/** Onde a bola vai tocar a areia. */
export function predictLanding(p: Vec3Like, v: Vec3Like) {
  return predictAtHeight(p, v, BALL.radius);
}
