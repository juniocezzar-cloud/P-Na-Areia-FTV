/**
 * Perfis de qualidade gráfica e detecção automática do aparelho.
 * O perfil escolhido é salvo no aparelho (localStorage).
 */
export type QualityLevel = "baixa" | "media" | "alta";
export type QualityChoice = QualityLevel | "auto";

export interface QualityProfile {
  level: QualityLevel;
  /** Densidade máxima de pixels renderizados (1 = sem retina). */
  maxPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  softShadows: boolean;
  /** Usa o HDRI (quando houver) como luz ambiente e reflexo. */
  environmentLighting: boolean;
  sandTextureSize: number;
  postProcessing: boolean;
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  baixa: {
    level: "baixa", maxPixelRatio: 1, antialias: false, shadows: false, shadowMapSize: 512,
    softShadows: false, environmentLighting: false, sandTextureSize: 256, postProcessing: false,
  },
  media: {
    level: "media", maxPixelRatio: 1.5, antialias: true, shadows: true, shadowMapSize: 1024,
    softShadows: false, environmentLighting: true, sandTextureSize: 512, postProcessing: false,
  },
  alta: {
    level: "alta", maxPixelRatio: 2, antialias: true, shadows: true, shadowMapSize: 2048,
    softShadows: true, environmentLighting: true, sandTextureSize: 1024, postProcessing: true,
  },
};

const STORAGE_KEY = "pna.quality";

export function loadQualityChoice(): QualityChoice {
  const v = localStorage.getItem(STORAGE_KEY);
  return v === "baixa" || v === "media" || v === "alta" || v === "auto" ? v : "auto";
}

export function saveQualityChoice(choice: QualityChoice): void {
  localStorage.setItem(STORAGE_KEY, choice);
}

export function resolveQuality(choice: QualityChoice): QualityProfile {
  return QUALITY_PROFILES[choice === "auto" ? detectQuality() : choice];
}

/** Heurística simples: núcleos, memória, GPU e tipo de aparelho. */
export function detectQuality(): QualityLevel {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const ua = navigator.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const gpu = getGpuName().toLowerCase();

  let score = 0;
  score += cores >= 8 ? 2 : cores >= 6 ? 1 : 0;
  score += memory >= 8 ? 2 : memory >= 4 ? 1 : 0;
  if (/apple gpu|apple m\d|adreno \(tm\) (7|8)\d\d|mali-g7[1-9]|mali-g[6-9]\d\d|immortalis|xclipse|nvidia|geforce|radeon/.test(gpu)) score += 2;
  if (/adreno \(tm\) [3-5]\d\d|mali-[4t]|powervr|sgx|swiftshader|llvmpipe/.test(gpu)) score -= 2;
  if (!isMobile) score += 1;

  // iPhones informam poucos núcleos e não informam memória, mas costumam ter boa GPU.
  if (/iPhone|iPad/.test(ua)) return score >= 3 ? "alta" : "media";
  if (score >= 5) return "alta";
  if (score >= 2) return "media";
  return "baixa";
}

function getGpuName(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch {
    return "";
  }
}

export function lowerLevel(level: QualityLevel): QualityLevel | null {
  return level === "alta" ? "media" : level === "media" ? "baixa" : null;
}
