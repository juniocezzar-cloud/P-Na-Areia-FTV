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
import type { BodyPart, PlayerAnim, PlayerState } from "./PlayerState";
import type { PlayerView, UniformLook } from "./PlayerView";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { contactForHeight, SHARK_CLIP, sharkContactTime } from "./SharkTiming";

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
/** Ossos usados no olhar e no ponto de contato com a bola. */
const CONTACT_BONES = ["Neck", "Head", "HeadTop_End", "Spine2", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg", "LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"];
/** Golpes em que o olhar se mistura pouco com a animação. */
const STRONG = new Set<PlayerAnim>(["kick", "shark", "serve", "celebrate"]);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Arquivo do jogador: esqueleto Mixamo + corpo + animações (gerado por tools/blender/build_player_glb.py). */
export const PLAYER_MODEL_URL = "assets/models/jogador.glb";

/**
 * Como cada estado do jogo usa as animações do arquivo.
 * Tempos em segundos dentro da animação original; `speed` ajusta a velocidade.
 * Os trechos foram escolhidos para o momento do contato coincidir com o toque na bola.
 */
/** Altura do pé na chapa (Soccer Pass), medida no modelo. */
const PASS_FOOT: Array<[number, number]> = [[0.5, 0.36], [0.55, 0.43], [0.6, 0.74], [0.65, 0.86]];

interface Clip {
  group: string; from?: number; to?: number; loop: boolean; speed: number;
  /** Momento (s, na animação original) em que o corpo encontra a bola. Com ele, o golpe começa
   *  `lead` segundos antes do toque, e o contato da animação cai junto com o da bola. */
  contact?: number;
  /** Altura da parte do corpo ao longo do golpe [tempo, altura]: o contato vai para o momento em
   *  que ela está na altura da bola (pé subindo na chapa, peito descendo ao amortecer). */
  heights?: Array<[number, number]>;
}
const CLIPS: Record<PlayerAnim, Clip> = {
  idle: { group: "Idle", loop: true, speed: 1 },
  ready: { group: "Ready", loop: true, speed: 1 },
  run: { group: "Run", loop: true, speed: 1 },
  run_back: { group: "RunBack", loop: true, speed: 1 },
  strafe_l: { group: "StrafeL", loop: true, speed: 1 },
  strafe_r: { group: "StrafeR", loop: true, speed: 1 },
  // giro parado: só os passos (o arquivo vem sem a rotação; quem gira é o jogo)
  turn_l: { group: "TurnL", from: 0.05, to: 0.93, loop: false, speed: 1.9 },
  turn_r: { group: "TurnR", from: 0.05, to: 0.93, loop: false, speed: 1.9 },
  // Quedas depois do shark (nunca em pé). De lado: mão na areia, deita de lado e senta (trecho do Stumbling)...
  fall_side: { group: "Dive", from: 1.38, to: 2.3, loop: false, speed: 1.15 },
  // ...e levanta da areia (Getting Up, a partir de sentado).
  getup: { group: "GetUp", from: 0.15, to: 1.75, loop: false, speed: 1.4 },
  // De quatro apoios: o fim do Backflip cai agachado com as mãos na areia (a pose abaixo baixa mais o corpo) e levanta.
  fall_front: { group: "Backflip", from: 1.8, to: 3.0, loop: false, speed: 1 },
  // Pulo neutro (braços para cima, pernas soltas), do impulso até a aterrissagem.
  jump: { group: "Jump", from: 0.45, to: 1.4, loop: false, speed: 1 },
  // Cabeceio parado: cabeça vai na bola em ~0,55 s.
  touch_cabeca: { group: "Header", from: 0.2, to: 1.05, loop: false, speed: 1.2, contact: 0.53 },
  // Peito: agacha e amortece (reforçado pela pose de "peito aberto" abaixo).
  touch_peito: { group: "ChestTouch", from: 0.05, to: 0.95, loop: false, speed: 1.2, contact: 0.55, heights: [[0.3, 1.23], [0.45, 1.15], [0.55, 1.1]] },
  touch_coxa: { group: "ThighTouch", from: 0, to: 0.63, loop: false, speed: 1, contact: 0.25, heights: [[0.15, 0.86], [0.25, 1.01], [0.35, 1.06]] },
  // Pé: perna esticada para a frente (trecho final do chute, mais lento).
  touch_pe: { group: "Pass", from: 0.3, to: 1.25, loop: false, speed: 1.3, contact: 0.6, heights: PASS_FOOT },
  // Chapa (ataque no chão): o pé chega na bola ~0,1 s depois do início.
  kick: { group: "Pass", from: 0.3, to: 1.2, loop: false, speed: 1.5, contact: 0.6, heights: PASS_FOOT },
  // Saque: passada, perna de trás vai atrás e chuta; contato em 0,8 s (0,3 s depois do início).
  // saque com corrida: começa nos dois últimos passos (o jogo anda junto, veja SERVE_RUN no Game)
  serve: { group: "Kick", from: 0.33, to: 1.35, loop: false, speed: 1.1, contact: 0.8 },
  // Shark: salto mortal para trás (Run To Flip), do último passo até antes de cair; o contato vai para o
  // momento em que o pé passa pela altura da bola (veja SharkTiming).
  shark: { group: "SharkFlip", from: SHARK_CLIP.from, to: SHARK_CLIP.to, loop: false, speed: SHARK_CLIP.speed },
  celebrate: { group: "Celebrate", loop: true, speed: 1 },
};
/** Cabeceio no ar: continua o pulo com o movimento de cabeça do "cabeceio com pulo". */
const FALLBACK: Partial<Record<PlayerAnim, PlayerAnim>> = { ready: "idle", strafe_l: "run", strafe_r: "run", turn_l: "idle", turn_r: "idle", shark: "jump", fall_side: "idle", fall_front: "idle", getup: "idle" };
/** Corpo de cabeça para baixo, deitado ou rolando: a cabeça não acompanha a bola. */
const NO_LOOK = new Set<PlayerAnim>(["shark", "fall_side", "fall_front", "getup"]);

const AIR_HEADER: Clip = { group: "JumpHeader", from: 0.7, to: 1.5, loop: false, speed: 1.2, contact: 0.95 };

/**
 * Poses somadas por cima das animações, para os fundamentos ficarem claros mesmo de longe:
 * ângulos (graus) em cada osso, no eixo local; sobem rápido no contato e voltam devagar.
 */
type PoseKey = [bone: string, axis: "x" | "y" | "z", degrees: number];
interface PoseLayer {
  keys: PoseKey[]; rise: number; hold: number; fall: number;
  /** Quanto o corpo afunda (m) junto com a pose (pés entram um pouco na areia). */
  sink?: number;
}
const POSES: Partial<Record<PlayerAnim, PoseLayer>> = {
  // Peito: tronco arqueado para trás (peito para cima), braços para trás, olhando a bola.
  touch_peito: {
    rise: 0.08, hold: 0.25, fall: 0.3,
    keys: [["Spine", "x", -18], ["Spine1", "x", -18], ["Spine2", "x", -14], ["Neck", "x", 12],
      ["LeftArm", "z", -35], ["RightArm", "z", 35]],
  },
  // Queda de quatro apoios: corpo mais baixo, tronco mais inclinado e braços esticados até a areia.
  fall_front: {
    rise: 0.22, hold: 0.5, fall: 0.35, sink: 0.08,
    keys: [["Spine", "x", 20], ["Spine1", "x", 18], ["Spine2", "x", 12], ["Neck", "x", -20],
      ["LeftArm", "x", -35], ["RightArm", "x", -35]],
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
const STRAFE_SPEED = 4.4;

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
    const wanted = new Set([...Object.values(POSES).flatMap((p) => p!.keys.map((k) => k[0])), ...CONTACT_BONES]);
    for (const n of model.getDescendants(false)) {
      const m = /mixamorig:(\w+)$/.exec(n.name);
      if (m && wanted.has(m[1]) && n instanceof TransformNode) this.bones.set(m[1], n);
    }
    // Depois que as animações posicionam os ossos, soma a pose do fundamento.
    scene.onAfterAnimationsObservable.add(() => {
      const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
      this.applyPose(dt);
      this.applyLook(dt);
    });

    for (const g of entries.animationGroups) {
      const base = g.name.replace(`${name}_`, "");
      g.stop();
      g.enableBlending = true;
      // golpes rápidos misturam depressa, para o contato não "borrar"
      // (a queda de lado mistura devagar: o corpo "desaba" do salto para a areia)
      g.blendingSpeed = /Kick|Pass|Header|Chest|Thigh/.test(base) ? 0.3 : base === "SharkFlip" ? 0.2 : base === "Dive" ? 0.08 : 0.12;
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

    if (s.anim !== this.currentAnim || s.animTime < this.lastAnimTime) this.play(s.anim, s.animLead, s.animContactY);
    this.lastAnimTime = s.animTime;
    // Corrida acompanha a velocidade real do boneco.
    const ref = s.anim === "run" ? RUN_SPEED : s.anim === "run_back" ? RUN_BACK_SPEED : s.anim === "strafe_l" || s.anim === "strafe_r" ? STRAFE_SPEED : 0;
    if (this.current && ref > 0) this.current.speedRatio = Math.max(0.55, Math.hypot(s.vx, s.vz) / ref);
    if (this.ring.isVisible) this.ring.rotation.y += 0.03;
  }

  private play(anim: PlayerAnim, lead = 0, contactY = 0): void {
    let clip = anim === "touch_cabeca" && this.currentAnim === "jump" ? AIR_HEADER : CLIPS[anim];
    // Arquivo antigo (sem as animações novas, ex.: cache): usa a mais parecida.
    const alt = FALLBACK[anim];
    if (!this.groups.has(clip.group) && alt) clip = CLIPS[alt];
    this.pose = POSES[anim] ?? null;
    this.poseTime = 0;
    const g = this.groups.get(clip.group);
    this.currentAnim = anim;
    if (!g) return;
    const fps = this.fps.get(clip.group) ?? 60;
    // Com o momento do contato conhecido, começa `lead` segundos antes dele (sem passar do preparo do trecho).
    const contact = anim === "shark" && clip.group === "SharkFlip" ? sharkContactTime(lead, contactY)
      : clip.heights && contactY > 0 ? contactForHeight(clip.heights, contactY, (clip.from ?? 0) + lead * clip.speed) : clip.contact;
    const fromSec = contact !== undefined ? Math.max(clip.from ?? 0, contact - lead * clip.speed) : clip.from;
    const from = fromSec !== undefined ? fromSec * fps : g.from;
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
    if (pose.sink) (this.root.getChildren()[0] as TransformNode).position.y -= pose.sink * w;
    for (const [bone, axis, deg] of pose.keys) {
      const node = this.bones.get(bone);
      if (!node?.rotationQuaternion) continue;
      const a = (deg * Math.PI / 180) * w;
      Quaternion.RotationAxisToRef(axis === "x" ? AXIS_X : axis === "y" ? AXIS_Y : AXIS_Z, a, this.tmpQ);
      node.rotationQuaternion.multiplyInPlace(this.tmpQ);
    }
  }

  private lastAnimTime = 0;
  private lookTarget: { x: number; y: number; z: number } | null = null;
  private look = { yaw: 0, pitch: 0, w: 0 };

  lookAt(target: { x: number; y: number; z: number } | null): void {
    this.lookTarget = target;
  }

  /**
   * A cabeça acompanha a bola: gira pescoço e cabeça (até ~65° para os lados e ~35° para cima),
   * somado à animação. Nos golpes fortes o olhar fica mais "preso" ao movimento.
   */
  private applyLook(dt: number): void {
    if (!this.current?.isPlaying) return;
    const t = this.lookTarget;
    const k = Math.min(1, dt * 9);
    let yaw = 0, pitch = 0, w = 0;
    if (t) {
      const p = this.root.position, f = this.root.rotation.y;
      const model = this.root.getChildren()[0] as TransformNode;
      const headY = model.position.y + 1.62;
      const rel = wrapAngle(Math.atan2(t.x - p.x, t.z - p.z) - f);
      // Bola atrás das costas: não força o pescoço, volta para a frente.
      const a = this.currentAnim;
      w = Math.abs(rel) > 2.0 || (a && NO_LOOK.has(a)) ? 0 : a && STRONG.has(a) ? 0.35 : 1;
      yaw = Math.max(-1.15, Math.min(1.15, rel));
      pitch = Math.max(-0.45, Math.min(0.6, Math.atan2(t.y - headY, Math.max(0.3, Math.hypot(t.x - p.x, t.z - p.z)))));
    }
    const L = this.look;
    L.yaw += (yaw - L.yaw) * k; L.pitch += (pitch - L.pitch) * k; L.w += (w - L.w) * k;
    // Eixos dos ossos do Mixamo: Y positivo vira para a esquerda do jogador; X negativo olha para cima.
    for (const [bone, share] of [["Neck", 0.4], ["Head", 0.6]] as const) {
      const node = this.bones.get(bone);
      if (!node?.rotationQuaternion) continue;
      Quaternion.RotationAxisToRef(AXIS_Y, -L.yaw * share * L.w, this.tmpQ);
      node.rotationQuaternion.multiplyInPlace(this.tmpQ);
      Quaternion.RotationAxisToRef(AXIS_X, -L.pitch * share * L.w, this.tmpQ);
      node.rotationQuaternion.multiplyInPlace(this.tmpQ);
    }
  }

  /** Onde a bola encosta em cada parte do corpo, na pose atual da animação. */
  contactPoint(part: BodyPart): { x: number; y: number; z: number } {
    const f = this.root.rotation.y;
    const fx = Math.sin(f), fz = Math.cos(f);
    const pos = (n: string) => this.bones.get(n)?.getAbsolutePosition();
    const mid = (a?: Vector3, b?: Vector3) => (a && b ? a.add(b).scaleInPlace(0.5) : a ?? b);
    const higher = (a?: Vector3, b?: Vector3) => (a && b ? (a.y >= b.y ? a : b) : a ?? b);
    let c: Vector3 | undefined, ahead = 0.16;
    if (part === "cabeca") { c = mid(pos("Head"), pos("HeadTop_End")); ahead = 0.18; }
    else if (part === "peito") { c = pos("Spine2"); ahead = 0.24; }
    else if (part === "coxa") {
      const l = mid(pos("LeftUpLeg"), pos("LeftLeg")), r = mid(pos("RightUpLeg"), pos("RightLeg"));
      c = higher(l, r); ahead = 0.14; if (c) c = c.add(new Vector3(0, 0.1, 0));
    } else {
      c = higher(mid(pos("LeftFoot"), pos("LeftToeBase")), mid(pos("RightFoot"), pos("RightToeBase"))); ahead = 0.1;
      if (c) c = c.add(new Vector3(0, 0.08, 0));
    }
    const p = this.root.position;
    if (!c) return { x: p.x + fx * 0.3, y: { pe: 0.45, coxa: 0.85, peito: 1.35, cabeca: 1.85 }[part], z: p.z + fz * 0.3 };
    return { x: c.x + fx * ahead, y: c.y, z: c.z + fz * ahead };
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
