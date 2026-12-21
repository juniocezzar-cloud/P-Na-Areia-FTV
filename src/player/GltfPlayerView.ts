import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { Lighting } from "../render/Lighting";
import type { PlayerAnim, PlayerState } from "./PlayerState";
import type { PlayerView, UniformLook } from "./PlayerView";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";

/** Estampas dos uniformes: carregadas uma vez e compartilhadas por todos os jogadores. */
const kitTextures = new Map<string, Texture>();
function kitTexture(scene: Scene, kit: string, part: "camisa" | "short"): Texture {
  const key = `${kit}_${part}`;
  let t = kitTextures.get(key);
  if (!t || t.getScene() !== scene) {
    t = new Texture(`assets/uniformes/${key}.jpg`, scene, false, false);  // UV do glTF: sem inverter
    t.coordinatesIndex = 1;  // segunda camada de UV ("kit")
    kitTextures.set(key, t);
  }
  return t;
}

const AXIS_X = new Vector3(1, 0, 0), AXIS_Y = new Vector3(0, 1, 0), AXIS_Z = new Vector3(0, 0, 1);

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
  // Pulo neutro (braços para cima, pernas soltas), do impulso até a aterrissagem.
  jump: { group: "Jump", from: 0.45, to: 1.4, loop: false, speed: 1 },
  // Cabeceio parado: cabeça vai na bola em ~0,55 s.
  touch_cabeca: { group: "Header", from: 0.4, to: 1.05, loop: false, speed: 1.2 },
  // Peito: agacha e amortece (reforçado pela pose de "peito aberto" abaixo).
  touch_peito: { group: "ChestTouch", from: 0.05, to: 0.85, loop: false, speed: 1.2 },
  touch_coxa: { group: "ThighTouch", from: 0.1, to: 0.63, loop: false, speed: 1 },
  // Pé: perna esticada para a frente (trecho final do chute, mais lento).
  touch_pe: { group: "Pass", from: 0.42, to: 1.25, loop: false, speed: 1.3 },
  // Chapa (ataque no chão): o pé chega na bola ~0,1 s depois do início.
  kick: { group: "Pass", from: 0.38, to: 1.2, loop: false, speed: 1.5 },
  // Saque: passada, perna de trás vai atrás e chuta; contato em 0,8 s (0,3 s depois do início).
  serve: { group: "Kick", from: 0.5, to: 1.35, loop: false, speed: 1 },
  shark: { group: "SharkAttack", from: 0.15, to: 0.7, loop: false, speed: 1.1 },
  celebrate: { group: "Celebrate", loop: true, speed: 1 },
};
/** Cabeceio no ar: continua o pulo com o movimento de cabeça do "cabeceio com pulo". */
const AIR_HEADER: Clip = { group: "JumpHeader", from: 0.88, to: 1.5, loop: false, speed: 1.2 };

/**
 * Poses somadas por cima das animações, para os fundamentos ficarem claros mesmo de longe:
 * ângulos (graus) em cada osso, no eixo local; sobem rápido no contato e voltam devagar.
 */
type PoseKey = [bone: string, axis: "x" | "y" | "z", degrees: number];
interface PoseLayer { keys: PoseKey[]; rise: number; hold: number; fall: number }
const POSES: Partial<Record<PlayerAnim, PoseLayer>> = {
  // Peito: tronco arqueado para trás (peito para cima), braços para trás, olhando a bola.
  touch_peito: {
    rise: 0.08, hold: 0.25, fall: 0.3,
    keys: [["Spine", "x", -18], ["Spine1", "x", -18], ["Spine2", "x", -14], ["Neck", "x", 12],
      ["LeftArm", "z", -35], ["RightArm", "z", 35]],
  },
  // Cabeceio: tronco vem para a frente e a cabeça "bate" na bola.
  touch_cabeca: {
    rise: 0.06, hold: 0.1, fall: 0.3,
    keys: [["Spine1", "x", 12], ["Spine2", "x", 12], ["Neck", "x", 16], ["Head", "x", 14]],
  },
};

/** Velocidade (m/s) em que a corrida original do Mixamo foi gravada. */
const RUN_SPEED = 6;
const RUN_BACK_SPEED = 3.2;

export class GltfPlayerView implements PlayerView {
  readonly root: TransformNode;
  private groups = new Map<string, AnimationGroup>();
  private fps = new Map<string, number>();
  private current: AnimationGroup | null = null;
  private bones = new Map<string, TransformNode>();
  private pose: PoseLayer | null = null;
  private poseTime = 0;
  private tmpQ = new Quaternion();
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
  private trimMats: PBRMaterial[] = [];
  private scene: Scene;

  setColors(shirt: Color3, shorts: Color3, look: UniformLook = {}): void {
    const white = Color3.White();
    for (const m of this.shirtMats) {
      m.albedoTexture = look.kit ? kitTexture(this.scene, look.kit, "camisa") : null;
      m.albedoColor = look.kit ? white : shirt.clone();
    }
    for (const m of this.shortsMats) {
      m.albedoTexture = look.kit ? kitTexture(this.scene, look.kit, "short") : null;
      m.albedoColor = look.kit ? white : shorts.clone();
    }
    for (const m of this.trimMats) m.albedoColor = (look.trim ?? shorts).clone();
  }

  constructor(scene: Scene, lighting: Lighting, container: AssetContainer, shirt: Color3, shorts: Color3, name: string) {
    this.scene = scene;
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
        if (mm.name.includes("trim")) this.trimMats.push(mm);
      };
      if (mat && "subMaterials" in mat) (mat as { subMaterials: (typeof mat)[] }).subMaterials.forEach(recolor);
      else recolor(mat);
    }

    this.setColors(shirt, shorts);

    // Ossos usados nas poses somadas
    const wanted = new Set(Object.values(POSES).flatMap((p) => p!.keys.map((k) => k[0])));
    for (const n of model.getDescendants(false)) {
      const m = /mixamorig:(\w+)$/.exec(n.name);
      if (m && wanted.has(m[1]) && n instanceof TransformNode) this.bones.set(m[1], n);
    }
    // Depois que as animações posicionam os ossos, soma a pose do fundamento.
    scene.onAfterAnimationsObservable.add(() => this.applyPose(scene.getEngine().getDeltaTime() / 1000));

    for (const g of entries.animationGroups) {
      const base = g.name.replace(`${name}_`, "");
      g.stop();
      g.enableBlending = true;
      // golpes rápidos misturam depressa, para o contato não "borrar"
      g.blendingSpeed = /Kick|Pass|Header|Chest|Shark|Thigh/.test(base) ? 0.3 : 0.12;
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
    const clip = anim === "touch_cabeca" && this.currentAnim === "jump" ? AIR_HEADER : CLIPS[anim];
    this.pose = POSES[anim] ?? null;
    this.poseTime = 0;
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

  private applyPose(dt: number): void {
    const pose = this.pose;
    if (!pose) return;
    // Só soma enquanto a animação está rodando (ela reescreve os ossos a cada quadro);
    // com a animação parada, somar de novo acumularia a rotação.
    if (!this.current?.isPlaying) { this.pose = null; return; }
    this.poseTime += Math.min(dt, 0.05);
    const t = this.poseTime;
    const total = pose.rise + pose.hold + pose.fall;
    if (t >= total) { this.pose = null; return; }
    const ease = (x: number) => x * x * (3 - 2 * x);
    const w = t < pose.rise ? ease(t / pose.rise) : t < pose.rise + pose.hold ? 1 : 1 - ease((t - pose.rise - pose.hold) / pose.fall);
    for (const [bone, axis, deg] of pose.keys) {
      const node = this.bones.get(bone);
      if (!node?.rotationQuaternion) continue;
      const a = (deg * Math.PI / 180) * w;
      Quaternion.RotationAxisToRef(axis === "x" ? AXIS_X : axis === "y" ? AXIS_Y : AXIS_Z, a, this.tmpQ);
      node.rotationQuaternion.multiplyInPlace(this.tmpQ);
    }
  }

  /** Depuração: força uma pose (para ajustar os ângulos). */
  debugPose(anim: PlayerAnim): void {
    this.pose = POSES[anim] ?? null;
    this.poseTime = 0;
  }

  setHighlighted(on: boolean): void {
    this.ring.isVisible = on;
  }

  dispose(): void {
    this.root.dispose();
  }
}
