import type { Difficulty } from "./gameplay";
import type { TimeOfDay } from "../render/Lighting";

/** Cores de uniforme disponíveis. `hud` é a cor da dupla no placar e nos alvos. */
export const UNIFORMS = {
  laranja: { label: "Laranja", shirt: "#f28c1f", shorts: "#1e1e24", hud: "#f28c28" },
  vermelho: { label: "Vermelho", shirt: "#d42a2a", shorts: "#1e1e24", hud: "#e03b3b" },
  amarelo: { label: "Amarelo", shirt: "#f5c518", shorts: "#1d3557", hud: "#e8b80f" },
  verde: { label: "Verde", shirt: "#23a455", shorts: "#f2f2f2", hud: "#2a9d5c" },
  azul: { label: "Azul", shirt: "#1f61bf", shorts: "#f2f2f2", hud: "#1b5fae" },
  celeste: { label: "Celeste", shirt: "#5ab8f0", shorts: "#f2f2f2", hud: "#3a9bd8" },
  roxo: { label: "Roxo", shirt: "#7b3fc4", shorts: "#1e1e24", hud: "#7b3fc4" },
  preto: { label: "Preto", shirt: "#1c1c20", shorts: "#f2f2f2", hud: "#333338" },
  branco: { label: "Branco", shirt: "#f4f4f4", shorts: "#1d3557", hud: "#8a8f98" },
} as const;
export type UniformId = keyof typeof UNIFORMS;

/** Quem você controla: troca automática ou sempre o mesmo lado da quadra. */
export type ControlMode = "auto" | "esquerda" | "direita";
export type JoystickMode = "flutuante" | "fixo";
export type ButtonSize = "pequeno" | "normal" | "grande" | "enorme";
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
  /** Efeitos (bola, apito, torcida) e música do menu. */
  sfx: boolean;
  music: boolean;
}

const DEFAULTS: GameSettings = {
  target: 18, sets: 1, difficulty: "normal", myUniform: "laranja", oppUniform: "azul",
  control: "auto", help: true, joystick: "flutuante", buttons: "normal", sfx: true, music: true,
};

const KEY = "pna.settings";

export function loadSettings(): GameSettings {
  let saved: Partial<GameSettings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem("pna.options") ?? "{}");
  } catch { /* preferências corrompidas: usa o padrão */ }
  const s = { ...DEFAULTS, ...saved };
  if (!(s.myUniform in UNIFORMS)) s.myUniform = DEFAULTS.myUniform;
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
