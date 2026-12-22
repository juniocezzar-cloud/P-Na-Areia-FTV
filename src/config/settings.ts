import type { Difficulty } from "./gameplay";
import type { TimeOfDay } from "../render/Lighting";

/**
 * Uniforme: cores (camisa, short, acabamento) e, nos estampados, as texturas geradas por
 * tools/uniformes/gerar_uniformes.py. `hud` é a cor da dupla no placar e nos alvos.
 */
export interface Uniform {
  label: string; shirt: string; shorts: string; hud: string;
  /** Gola, cava e barra da manga. Sem valor, usa a cor do short. */
  trim?: string;
  /** Nome das texturas em assets/uniformes/ (<kit>_camisa.jpg e <kit>_short.jpg). */
  kit?: string;
}

export const UNIFORMS = {
  marinho_ouro: { label: "Marinho e Ouro", shirt: "#14214f", shorts: "#0e1838", hud: "#d1a54e", trim: "#d1a54e", kit: "marinho_ouro" },
  vinho_raio: { label: "Vinho Raio", shirt: "#6e1426", shorts: "#6e1426", hud: "#a3213b", trim: "#f3eeee", kit: "vinho_raio" },
  marinho_topo: { label: "Marinho Topo", shirt: "#14214f", shorts: "#14214f", hud: "#3554a8", trim: "#c99a52", kit: "marinho_topo" },
  azul_onda: { label: "Azul Onda", shirt: "#1f4fb8", shorts: "#1a2142", hud: "#2f6ad6", trim: "#101a3a", kit: "azul_onda" },
  laranja: { label: "Laranja", shirt: "#f28c1f", shorts: "#1e1e24", hud: "#f28c28" },
  vermelho: { label: "Vermelho", shirt: "#d42a2a", shorts: "#1e1e24", hud: "#e03b3b" },
  amarelo: { label: "Amarelo", shirt: "#f5c518", shorts: "#1d3557", hud: "#e8b80f" },
  verde: { label: "Verde", shirt: "#23a455", shorts: "#f2f2f2", hud: "#2a9d5c" },
  azul: { label: "Azul", shirt: "#1f61bf", shorts: "#f2f2f2", hud: "#1b5fae" },
  celeste: { label: "Celeste", shirt: "#5ab8f0", shorts: "#f2f2f2", hud: "#3a9bd8" },
  roxo: { label: "Roxo", shirt: "#7b3fc4", shorts: "#1e1e24", hud: "#7b3fc4" },
  preto: { label: "Preto", shirt: "#1c1c20", shorts: "#f2f2f2", hud: "#333338" },
  branco: { label: "Branco", shirt: "#f4f4f4", shorts: "#1d3557", hud: "#8a8f98" },
} satisfies Record<string, Uniform>;
export type UniformId = keyof typeof UNIFORMS;
export const uniformOf = (id: UniformId): Uniform => UNIFORMS[id];

/** Amostra para as opções: a frente da camisa estampada ou a cor lisa. */
export function uniformSwatch(id: UniformId): string {
  const u = uniformOf(id);
  return u.kit ? `url(assets/uniformes/${u.kit}_camisa.jpg) 0 12% / 200% 150%` : u.shirt;
}

/** Quem você controla: troca automática ou sempre o mesmo lado da quadra. */
export type ControlMode = "auto" | "esquerda" | "direita";
export type JoystickMode = "flutuante" | "fixo";
export type ButtonSize = "pequeno" | "normal" | "grande" | "enorme";
/** Ataque no celular: quatro botões (CHAPA/SHARK/PEITO/CABEÇA) ou um só (ATAQUE automático). */
export type AttackButtons = "fase" | "simples";
export const BUTTON_SCALE: Record<ButtonSize, number> = { pequeno: 0.82, normal: 1, grande: 1.15, enorme: 1.3 };

/** Preferências do jogador (salvas no aparelho). Gráficos e horário ficam em chaves próprias. */
export interface GameSettings {
  target: 12 | 18;
  sets: 1 | 3;
  difficulty: Difficulty;
  myUniform: UniformId;
  oppUniform: UniformId;
  control: ControlMode;
  /** Ajuda de posicionamento: alvo de onde a bola vai cair. */
  help: boolean;
  joystick: JoystickMode;
  buttons: ButtonSize;
  attackButtons: AttackButtons;
  /** Câmera do começo da partida: panorâmica (de lado, como na TV) ou de costas (atrás da sua dupla). */
  camera: "panoramica" | "costas";
  /** Efeitos (bola, apito, torcida) e música do menu. */
  sfx: boolean;
  music: boolean;
}

const DEFAULTS: GameSettings = {
  target: 18, sets: 1, difficulty: "normal", myUniform: "marinho_ouro", oppUniform: "vinho_raio",
  control: "auto", help: true, joystick: "flutuante", buttons: "normal", attackButtons: "fase", camera: "panoramica", sfx: true, music: true,
};

const KEY = "pna.settings";

export function loadSettings(): GameSettings {
  let saved: Partial<GameSettings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem("pna.options") ?? "{}");
  } catch { /* preferências corrompidas: usa o padrão */ }
  const s = { ...DEFAULTS, ...saved };
  if (!(s.myUniform in UNIFORMS)) s.myUniform = DEFAULTS.myUniform;
  // versões antigas: "separados"/"um" viram botões por fase (o controle simples é escolhido de novo nas opções)
  if (s.attackButtons !== "simples") s.attackButtons = "fase";
  if (s.camera !== "costas") s.camera = "panoramica";
  if (!(s.oppUniform in UNIFORMS)) s.oppUniform = DEFAULTS.oppUniform;
  return s;
}

export function saveSettings(s: GameSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function loadTimeOfDay(): TimeOfDay {
  return localStorage.getItem("pna.time") === "dia" ? "dia" : "por_do_sol";
}

export function saveTimeOfDay(t: TimeOfDay): void {
  localStorage.setItem("pna.time", t);
}
