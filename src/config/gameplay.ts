/** Constantes de física e jogabilidade. Ajuste aqui para "afinar" o jogo. */
export const PHYSICS = {
  gravity: 9.81,
  fixedStep: 1 / 60,
};

export const BALL = {
  /** Bola de futevôlei (tamanho 5): ~22 cm de diâmetro, ~420 g. */
  radius: 0.11,
  mass: 0.42,
  sandRestitution: 0.28,
  sandFriction: 0.9,
  netRestitution: 0.15,
  linearDamping: 0.02,
};

export const PLAYER = {
  height: 1.8,
  radius: 0.3,
  runSpeed: 6.2,
  acceleration: 32,
  jumpVelocity: 4.4,
  /** Distância horizontal máxima para alcançar a bola. */
  reach: 1.05,
  /** Altura máxima de contato (topo da cabeça + um pouco), relativa aos pés. */
  maxContactHeight: 2.05,
  /** Tempo em que um botão apertado "fica valendo" esperando a bola chegar. */
  actionBuffer: 0.38,
  actionCooldown: 0.45,
  /** O jogador não pode passar desta distância da rede. */
  netClearance: 0.35,
  /** Quanto o jogador pode sair da quadra para buscar a bola. */
  outsideMargin: 4,
};

/** Alturas de referência para escolher a parte do corpo (relativas aos pés). */
/**
 * Altura da bola (acima dos pés) para cada parte do corpo. Combinam com as poses das animações:
 * o pé da chapa sobe de 0,4 a 0,9 m, a coxa fica em 0,9 a 1,05 m, o peito (agachado
 * amortecendo) em 1,1 a 1,25 m e a cabeça em ~1,65 m.
 */
export const BODY_PARTS = {
  foot: 0.75,
  thigh: 1.06,
  chest: 1.45,
  // acima disso: cabeça
};

export type Difficulty = "facil" | "normal" | "dificil";

export const AI_LEVELS: Record<Difficulty, { reaction: number; speed: number; error: number; miss: number }> = {
  facil: { reaction: 0.35, speed: 0.8, error: 1.4, miss: 0.18 },
  normal: { reaction: 0.2, speed: 0.92, error: 1.0, miss: 0.08 },
  dificil: { reaction: 0.1, speed: 1.0, error: 0.6, miss: 0.03 },
};

/**
 * Preparo do golpe: a animação começa este tempo (s) antes do contato. O jogador decide o toque
 * olhando onde a bola vai estar no fim do preparo; nesse intervalo a bola segue a trajetória dela,
 * encosta na parte do corpo e só então sai (o corpo não "reage depois" da bola).
 * Bolas rápidas encurtam o preparo (veja touchLead em Skills).
 */
export const TOUCH_LEAD = 0.17;
