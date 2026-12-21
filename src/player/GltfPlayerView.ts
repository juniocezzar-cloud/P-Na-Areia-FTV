import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import type { Lighting } from "../render/Lighting";
import type { PlayerAnim, PlayerState } from "./PlayerState";
import type { PlayerView } from "./PlayerView";

/**
 * Boneco realista a partir de um arquivo glTF/GLB (ex.: personagem + animações do Mixamo).
 * AINDA NÃO É USADO: fica pronto para a etapa de visual realista.
 *
 * Como usar:
 *   1. Exporte o personagem do Mixamo em FBX, converta para GLB (Blender) juntando as
 *      animações num só arquivo. Dê às animações os nomes da tabela ANIM_NAMES.
 *   2. Coloque em public/assets/models/jogador.glb e registre em ASSETS.md.
 *   3. Em Game.ts, troque `new CapsulePlayerView(...)` por `await GltfPlayerView.load(...)`.
 */
export const ANIM_NAMES: Record<PlayerAnim, string> = {
  idle: "Idle",
  run: "Run",
  jump: "Jump",
  touch_pe: "FootTouch",
  touch_coxa: "ThighTouch",
  touch_peito: "ChestTouch",
  touch_cabeca: "Header",
  kick: "Kick",
  shark: "SharkAttack",
  celebrate: "Celebrate",
};

export class GltfPlayerView implements PlayerView {
  readonly root: TransformNode;
  private current: AnimationGroup | null = null;
  private currentAnim: PlayerAnim | null = null;
  private ring: Mesh;

  private constructor(scene: Scene, private groups: Map<string, AnimationGroup>, model: TransformNode) {
    this.root = new TransformNode("gltfPlayer", scene);
    model.parent = this.root;
    this.ring = MeshBuilder.CreateTorus("ring", { diameter: 0.95, thickness: 0.06 }, scene);
    const rm = new StandardMaterial("ringMat", scene);
    rm.emissiveColor = new Color3(1, 0.85, 0.2);
    rm.disableLighting = true;
    this.ring.material = rm;
    this.ring.parent = this.root;
    this.ring.isVisible = false;
  }

  static async load(scene: Scene, lighting: Lighting, url: string): Promise<GltfPlayerView> {
    // Carregado sob demanda: o loader glTF só entra no download quando for usado.
    await import("@babylonjs/loaders/glTF");
    const { LoadAssetContainerAsync } = await import("@babylonjs/core/Loading/sceneLoader");
    const container = await LoadAssetContainerAsync(url, scene);
    const entries = container.instantiateModelsToScene((n) => n, false);
    const model = entries.rootNodes[0] as TransformNode;
    for (const m of model.getChildMeshes()) {
      m.receiveShadows = true;
      lighting.addShadowCaster(m);
    }
    const groups = new Map(entries.animationGroups.map((g) => [g.name, g] as const));
    entries.animationGroups.forEach((g) => g.stop());
    return new GltfPlayerView(scene, groups, model);
  }

  sync(s: PlayerState): void {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.facing;
    if (s.anim !== this.currentAnim) {
      this.currentAnim = s.anim;
      const next = this.groups.get(ANIM_NAMES[s.anim]);
      if (next) {
        this.current?.stop();
        const loop = s.anim === "idle" || s.anim === "run" || s.anim === "celebrate";
        next.start(loop, 1);
        this.current = next;
      }
    }
  }

  setHighlighted(on: boolean): void {
    this.ring.isVisible = on;
  }

  dispose(): void {
    this.root.dispose();
  }
}
