/**
 * Tempos do shark attack (salto mortal para trás), medidos no modelo.
 * Animação base: "Run To Flip" do Mixamo (grupo SharkFlip): último passo, alavanca da perna,
 * corpo deitado no ar e, no contato, quase de cabeça para baixo com as pernas para cima.
 * O próprio arquivo sobe o quadril (o jogador não usa o pulo do jogo no shark); no jogo fica só
 * metade dessa subida (LIFT em GltfPlayerView): o corpo gira baixo, com a cabeça perto da areia,
 * e a pose de contato estica a perna do chute para cima.
 * Usado pela animação (GltfPlayerView), pelo controle (quando cair) e pela decisão do golpe (Skills).
 */
export const SHARK_CLIP = {
  /** Começo do golpe: último passo antes da alavanca (s, na animação original). */
  from: 0.2,
  /** Fim do trecho usado do salto; depois disso entra a queda. */
  to: 1.12,
  speed: 1,
};

/**
 * Pé que chuta ao longo do salto (corpo no chão): [tempo, altura do ponto de contato, distância
 * à frente do corpo]. O atacante fica de lado, com a frente para a rede: o corpo deita para trás
 * (a cabeça se afasta da rede) e as pernas sobem pela frente, do lado da rede; o contato é com o pé
 * ainda à frente e subindo, com a perna esticando para cima. Medido no jogo com a subida reduzida e
 * a pose de contato (quadril a ~1,4 m e cabeça a ~1 m da areia no contato).
 */
export const SHARK_FOOT: Array<[number, number, number]> = [
  [0.76, 1.93, 0.76], [0.78, 2.07, 0.63], [0.8, 2.18, 0.47], [0.82, 2.28, 0.3], [0.84, 2.33, 0.1],
];

/**
 * Quanto o corpo fica de lado (rad) em relação à rede: 0 = de frente para a rede, π/2 = ombro
 * esquerdo para a rede. Como no shark de verdade: de lado para a rede, com os pés (e não a cabeça)
 * indo para ela no giro. `SHARK_AIM_TURN` = quanto o corpo vira na direção do alvo (paralela/diagonal).
 */
export const SHARK_SIDE_ANGLE = 0.75;
export const SHARK_AIM_TURN = 0.3;

/** Queda depois do contato: continua o giro e cai de lado ou de quatro apoios. */
export type SharkFall = "side" | "front";
/** Momento do salto (s, na animação) em que a queda começa a misturar. */
const FALL_AT: Record<SharkFall, number> = { side: 0.98, front: 1.08 };

/** Momento do golpe em que a parte do corpo está mais perto da altura `h` (sem ser antes de `earliest`). */
export function contactForHeight(table: ReadonlyArray<readonly number[]>, h: number, earliest: number): number {
  let best = table[table.length - 1][0], bestErr = Infinity;
  for (let i = 0; i + 1 < table.length; i++) {
    const [t0, h0] = table[i], [t1, h1] = table[i + 1];
    for (let k = 0; k <= 8; k++) {
      const t = t0 + (t1 - t0) * k / 8;
      if (t < earliest) continue;
      const err = Math.abs(h0 + (h1 - h0) * k / 8 - h);
      if (err < bestErr) { bestErr = err; best = t; }
    }
  }
  return best;
}

/** Interpola a tabela do pé no tempo `t`: [altura, distância à frente]. */
export function sharkFootAt(t: number): [number, number] {
  const T = SHARK_FOOT;
  if (t <= T[0][0]) return [T[0][1], T[0][2]];
  for (let i = 0; i + 1 < T.length; i++) {
    const [t0, h0, f0] = T[i], [t1, h1, f1] = T[i + 1];
    if (t <= t1) { const u = (t - t0) / (t1 - t0); return [h0 + (h1 - h0) * u, f0 + (f1 - f0) * u]; }
  }
  const last = T[T.length - 1];
  return [last[1], last[2]];
}

/** Momento do contato na animação para um shark que começa `lead` s antes da bola chegar na altura `h`. */
export function sharkContactTime(lead: number, h: number): number {
  return contactForHeight(SHARK_FOOT, h, SHARK_CLIP.from + lead * SHARK_CLIP.speed);
}

/** Quanto tempo depois do início do shark o corpo passa para a queda. */
export function sharkFallAt(lead: number, h: number, fall: SharkFall): number {
  return lead + Math.max(0.05, FALL_AT[fall] - sharkContactTime(lead, h)) / SHARK_CLIP.speed;
}
