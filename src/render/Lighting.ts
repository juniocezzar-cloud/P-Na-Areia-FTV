import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { CubeTexture } from "@babylonjs/core/Materials/Textures/cubeTexture";
import { HDRCubeTexture } from "@babylonjs/core/Materials/Textures/hdrCubeTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { QualityProfile } from "../core/Quality";

/**
 * Caminho do HDRI de ambiente. Coloque um arquivo .env (recomendado, pré-filtrado)
 * ou .hdr em public/assets/hdri/ e aponte aqui. Se o arquivo não existir,
 * o jogo usa um céu em gradiente e luzes simples.
 */
export const HDRI_PATH = "assets/hdri/praia.env";

export type TimeOfDay = "dia" | "por_do_sol";

/** Ajustes de cada horário: sol, luz ambiente, céu e neblina. */
const PRESETS: Record<TimeOfDay, {
  sunDir: [number, number, number]; sunColor: Color3; sunIntensity: number;
  ambient: number; ambientSky: Color3; ambientGround: Color3;
  sky: [string, string, string, string]; fog: Color3; clear: Color4; sea: Color3;
}> = {
  dia: {
    sunDir: [-0.45, -1, 0.35], sunColor: new Color3(1, 0.96, 0.88), sunIntensity: 2.6,
    ambient: 0.65, ambientSky: new Color3(1, 1, 1), ambientGround: new Color3(0.55, 0.48, 0.36),
    sky: ["#2f7fd1", "#8ec9f2", "#d9eefb", "#d9eefb"], fog: new Color3(0.82, 0.9, 0.97),
    clear: new Color4(0.55, 0.78, 0.96, 1), sea: new Color3(0.1, 0.45, 0.62),
  },
  por_do_sol: {
    // Sol baixo, atrás da arquibancada à esquerda: sombras longas na direção da câmera.
    sunDir: [0.55, -0.42, -0.72], sunColor: new Color3(1, 0.72, 0.45), sunIntensity: 2.4,
    ambient: 0.55, ambientSky: new Color3(1, 0.78, 0.62), ambientGround: new Color3(0.5, 0.36, 0.3),
    sky: ["#2b2f6b", "#c05a7a", "#f6a65a", "#ffd9a0"], fog: new Color3(0.98, 0.78, 0.6),
    clear: new Color4(0.98, 0.7, 0.5, 1), sea: new Color3(0.2, 0.32, 0.5),
  },
};

export class Lighting {
  readonly time: TimeOfDay;
  readonly seaColor: Color3;
  readonly fogColor: Color3;
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  shadows: ShadowGenerator | null = null;

  constructor(private scene: Scene, quality: QualityProfile, time: TimeOfDay = "por_do_sol") {
    const pr = PRESETS[time];
    this.time = time;
    this.seaColor = pr.sea;
    this.fogColor = pr.fog;
    scene.clearColor = pr.clear;
    scene.ambientColor = new Color3(0.3, 0.3, 0.3);

    this.ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
    this.ambient.intensity = pr.ambient;
    this.ambient.diffuse = pr.ambientSky;
    this.ambient.groundColor = pr.ambientGround;

    const dir = new Vector3(...pr.sunDir).normalize();
    this.sun = new DirectionalLight("sun", dir, scene);
    this.sun.position = dir.scale(-30);
    this.sun.intensity = pr.sunIntensity;
    this.sun.diffuse = pr.sunColor;

    this.createSky(pr.sky);
    if (time === "por_do_sol") this.createSunDisc(dir);

    if (quality.shadows) {
      // Limita a área de sombra à quadra para ter mais resolução onde importa.
      this.sun.shadowMinZ = 1;
      this.sun.shadowMaxZ = 60;
      this.sun.autoUpdateExtends = false;
      this.sun.orthoLeft = -22;
      this.sun.orthoRight = 22;
      this.sun.orthoTop = 22;
      this.sun.orthoBottom = -22;
      const sg = new ShadowGenerator(quality.shadowMapSize, this.sun);
      if (quality.softShadows) {
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
      } else {
        sg.usePoissonSampling = true;
      }
      sg.bias = 0.0015;
      sg.darkness = 0.35;
      this.shadows = sg;
    }

    if (quality.environmentLighting) void this.tryLoadHdri();
  }

  addShadowCaster(mesh: AbstractMesh): void {
    this.shadows?.addShadowCaster(mesh, true);
  }

  /** Tenta carregar o HDRI. Sem arquivo, segue com o céu simples. */
  private async tryLoadHdri(): Promise<void> {
    const url = HDRI_PATH;
    try {
      const res = await fetch(url, { method: "HEAD" });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || type.includes("text/html")) return;
    } catch {
      return;
    }
    const tex = url.endsWith(".hdr")
      ? new HDRCubeTexture(url, this.scene, 256, false, true, false, true)
      : CubeTexture.CreateFromPrefilteredData(url, this.scene);
    this.scene.environmentTexture = tex;
    this.scene.environmentIntensity = 0.9;
    this.ambient.intensity = 0.25;
  }

  /** Céu em gradiente (cúpula) — leve e sem arquivos externos. */
  /** Disco do sol no horizonte (só no pôr do sol). */
  private createSunDisc(dir: Vector3): void {
    const disc = MeshBuilder.CreateDisc("sunDisc", { radius: 9, tessellation: 32 }, this.scene);
    disc.position = dir.scale(-140);
    disc.position.y = Math.max(disc.position.y, 14);
    disc.lookAt(Vector3.Zero());
    const mat = new StandardMaterial("sunDiscMat", this.scene);
    mat.emissiveColor = new Color3(1, 0.85, 0.55);
    mat.disableLighting = true;
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    disc.material = mat;
    disc.isPickable = false;
  }

  private createSky(stops: [string, string, string, string]): void {
    const sky = MeshBuilder.CreateSphere("sky", { diameter: 300, segments: 16, sideOrientation: 1 }, this.scene);
    const tex = new DynamicTexture("skyTex", { width: 4, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, stops[0]);
    g.addColorStop(0.36, stops[1]);
    g.addColorStop(0.5, stops[2]);
    g.addColorStop(1, stops[3]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    tex.update();
    const mat = new StandardMaterial("skyMat", this.scene);
    mat.emissiveTexture = tex;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    sky.material = mat;
    sky.isPickable = false;
    sky.infiniteDistance = true;
    sky.freezeWorldMatrix();
  }
}
