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

export class Lighting {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  shadows: ShadowGenerator | null = null;

  constructor(private scene: Scene, quality: QualityProfile) {
    scene.clearColor = new Color4(0.55, 0.78, 0.96, 1);
    scene.ambientColor = new Color3(0.3, 0.3, 0.3);

    this.ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
    this.ambient.intensity = 0.65;
    this.ambient.groundColor = new Color3(0.55, 0.48, 0.36);

    this.sun = new DirectionalLight("sun", new Vector3(-0.45, -1, 0.35).normalize(), scene);
    this.sun.position = new Vector3(12, 25, -10);
    this.sun.intensity = 2.6;
    this.sun.diffuse = new Color3(1, 0.96, 0.88);

    this.createSky();

    if (quality.shadows) {
      // Limita a área de sombra à quadra para ter mais resolução onde importa.
      this.sun.shadowMinZ = 1;
      this.sun.shadowMaxZ = 60;
      this.sun.autoUpdateExtends = false;
      this.sun.orthoLeft = -16;
      this.sun.orthoRight = 16;
      this.sun.orthoTop = 16;
      this.sun.orthoBottom = -16;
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
  private createSky(): void {
    const sky = MeshBuilder.CreateSphere("sky", { diameter: 300, segments: 16, sideOrientation: 1 }, this.scene);
    const tex = new DynamicTexture("skyTex", { width: 4, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#2f7fd1");
    g.addColorStop(0.45, "#8ec9f2");
    g.addColorStop(0.52, "#d9eefb");
    g.addColorStop(1, "#d9eefb");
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
