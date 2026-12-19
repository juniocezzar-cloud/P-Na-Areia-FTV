import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Fábrica de materiais PBR. Todos os materiais do jogo passam por aqui,
 * então trocar uma cor por uma textura realista (albedo/normal/ORM)
 * é feito em um só lugar.
 */
export interface PbrOptions {
  color: Color3;
  roughness?: number;
  metallic?: number;
  albedoTexture?: Texture;
  bumpTexture?: Texture;
  alpha?: number;
  emissive?: Color3;
}

export function createPbr(scene: Scene, name: string, opts: PbrOptions): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = opts.color;
  m.roughness = opts.roughness ?? 0.8;
  m.metallic = opts.metallic ?? 0;
  if (opts.albedoTexture) m.albedoTexture = opts.albedoTexture;
  if (opts.bumpTexture) m.bumpTexture = opts.bumpTexture;
  if (opts.emissive) m.emissiveColor = opts.emissive;
  if (opts.alpha !== undefined && opts.alpha < 1) {
    m.alpha = opts.alpha;
  }
  return m;
}

/** Textura de areia gerada por código (ruído). Substituir por foto/PBR depois. */
export function createSandTexture(scene: Scene, size: number): DynamicTexture {
  const tex = new DynamicTexture("sandTex", { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < size * size; i++) {
    const n = rand();
    const grain = 0.86 + n * 0.14 - (rand() < 0.03 ? 0.12 : 0);
    img.data[i * 4] = 236 * grain;
    img.data[i * 4 + 1] = 214 * grain;
    img.data[i * 4 + 2] = 168 * grain;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

/** Textura da malha da rede (quadrados com transparência). */
export function createNetTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture("netTex", { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(20,20,20,0.95)";
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, size, size);
  tex.update();
  tex.hasAlpha = true;
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}
