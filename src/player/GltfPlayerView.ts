import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import type { Lighting } from "../render/Lighting";
import type { PlayerAnim, PlayerState } from "./PlayerState";
import type { PlayerView } from "./PlayerView";

/** Arquivo do jogador: esqueleto Mixamo + corpo + animações (gerado por tools/blender/build_player_glb.py). */
export const PLAYER_MODEL_URL = "assets/models/jogador.glb";

/**
 * Como cada estado do jogo usa as animações do arquivo.
 * Tempos em segundos dentro da animação original; `speed` ajusta a velocidade.
 * Os trechos foram escolhidos para o momento do contato coincidir com o toque na bola.
 */
interface Clip { group: string; from?: number; to?: number; loop: boolean; speed: number }
const CLIPS: Record<PlayerAnim, Clip> = {
  idle: { group: "Idle", loop: true, speed: 1 },
  run: { group: "Run", loop: true, speed: 1 },
  run_back: { group: "RunBack", loop: true, speed: 1 },
  // Cabeceio com pulo: da decolagem (quadro 28) até a aterrissagem, no ritmo do pulo do jogo.
  jump: { group: "JumpHeader", from: 0.9, to: 1.6, loop: false, speed: 0.63 },
  touch_cabeca: { group: "Header", from: 0.2, to: 1.1, loop: false, speed: 1.3 },
  touch_peito: { group: "ChestTouch", from: 0.15, to: 1.3, loop: false, speed: 1.4 },
  touch_coxa: { group: "ThighTouch", from: 0.1, to: 0.63, loop: false, speed: 1 },
  touch_pe: { group: "ThighTouch", from: 0.15, to: 0.63, loop: false, speed: 1.2 },
  kick: { group: "Kick", from: 0.6, to: 1.4, loop: false, speed: 1.25 },
  shark: { group: "SharkAttack", loop: false, speed: 1.2 },
  celebrate: { group: "Celebrate", loop: true, speed: 1 },
};
/** Velocidade (m/s) em que a corrida original do Mixamo foi gravada. */
const RUN_SPEED = 6;
const RUN_BACK_SPEED = 3.2;

export class GltfPlayerView implements PlayerView {
  readonly root: TransformNode;
  private groups = new Map<string, AnimationGroup>();
  private fps = new Map<string, number>();
  private current: AnimationGroup | null = null;
  private currentAnim: PlayerAnim | null = null;
  private ring: Mesh;
  private blob: Mesh;

  /** Carrega o arquivo uma vez; cada jogador é uma cópia (instância) dele. */
  static async loadContainer(scene: Scene, url = PLAYER_MODEL_URL): Promise<AssetContainer> {
    await import("@babylonjs/loaders/glTF");
    const { LoadAssetContainerAsync } = await import("@babylonjs/core/Loading/sceneLoader");
    return LoadAssetContainerAsync(url, scene);
  }

  private shirtMats: PBRMaterial[] = [];
  private shortsMats: PBRMaterial[] = [];

  setColors(shirt: Color3, shorts: Color3): void {
    for (const m of this.shirtMats) m.albedoColor = shirt.clone();
    for (const m of this.shortsMats) m.albedoColor = shorts.clone();
  }

  constructor(scene: Scene, lighting: Lighting, container: AssetContainer, shirt: Color3, shorts: Color3, name: string) {
    this.root = new TransformNode(`player_${name}`, scene);
    const entries = container.instantiateModelsToScene((n) => `${name}_${n}`, true);
    const model = entries.rootNodes[0] as TransformNode;
    model.parent = this.root;

    for (const m of model.getChildMeshes()) {
      m.receiveShadows = true;
      m.isPickable = false;
      lighting.addShadowCaster(m);
      const mat = m.material;
      // Cores do time: a camisa e o short vêm do arquivo com nomes fixos.
      const recolor = (mm: typeof mat) => {
        if (!(mm instanceof PBRMaterial)) return;
        if (mm.name.includes("shirt")) this.shirtMats.push(mm);
        if (mm.name.includes("shorts")) this.shortsMats.push(mm);
      };
      if (mat && "subMaterials" in mat) (mat as { subMaterials: (typeof mat)[] }).subMaterials.forEach(recolor);
      else recolor(mat);
    }

    this.setColors(shirt, shorts);

    for (const g of entries.animationGroups) {
      const base = g.name.replace(`${name}_`, "");
      g.stop();
      g.enableBlending = true;
      g.blendingSpeed = 0.12;
      this.groups.set(base, g);
    }
    // O loader converte segundos em quadros; descobrimos a taxa pelo tamanho da corrida (0,633 s).
    const run = this.groups.get("Run");
    const fps = run ? run.to / 0.6333 : 60;
    for (const k of this.groups.keys()) this.fps.set(k, fps);

    this.ring = MeshBuilder.CreateTorus(`ring_${name}`, { diameter: 0.95, thickness: 0.06, tessellation: 32 }, scene);
    const rm = new StandardMaterial(`ringMat_${name}`, scene);
    rm.emissiveColor = new Color3(1, 0.85, 0.2);
    rm.disableLighting = true;
    this.ring.material = rm;
    this.ring.position.y = 0.03;
    this.ring.parent = this.root;
    this.ring.isVisible = false;

    this.blob = MeshBuilder.CreateDisc(`blob_${name}`, { radius: 0.35, tessellation: 20 }, scene);
    this.blob.rotation.x = Math.PI / 2;
    const bm = new StandardMaterial(`blobMat_${name}`, scene);
    bm.diffuseColor = Color3.Black();
    bm.disableLighting = true;
    bm.alpha = 0.25;
    this.blob.material = bm;
    this.blob.parent = this.root;
    this.blob.position.y = 0.01;
    if (lighting.shadows) this.blob.isVisible = false;
    this.ring.isPickable = this.blob.isPickable = false;
  }

  sync(s: PlayerState): void {
    this.root.position.set(s.x, 0, s.z);
    const model = this.root.getChildren()[0] as TransformNode;
    model.position.y = s.y;
    this.root.rotation.y = s.facing;
    this.blob.scaling.setAll(Math.max(0.5, 1 - s.y));

    if (s.anim !== this.currentAnim) this.play(s.anim);
    // Corrida acompanha a velocidade real do boneco.
    if (this.current && (s.anim === "run" || s.anim === "run_back")) {
      const speed = Math.hypot(s.vx, s.vz);
      this.current.speedRatio = Math.max(0.5, speed / (s.anim === "run" ? RUN_SPEED : RUN_BACK_SPEED));
    }
    if (this.ring.isVisible) this.ring.rotation.y += 0.03;
  }

  private play(anim: PlayerAnim): void {
    // Cabeceio no ar: continua a animação do pulo (que já tem o cabeceio).
    if (anim === "touch_cabeca" && this.currentAnim === "jump") { this.currentAnim = anim; return; }
    const clip = CLIPS[anim];
    const g = this.groups.get(clip.group);
    this.currentAnim = anim;
    if (!g) return;
    const fps = this.fps.get(clip.group) ?? 60;
    const from = clip.from !== undefined ? clip.from * fps : g.from;
    const to = clip.to !== undefined ? Math.min(g.to, clip.to * fps) : g.to;
    if (this.current && this.current !== g) this.current.stop();
    g.start(clip.loop, clip.speed, from, to);
    this.current = g;
  }

  setHighlighted(on: boolean): void {
    this.ring.isVisible = on;
  }

  dispose(): void {
    this.root.dispose();
  }
}
