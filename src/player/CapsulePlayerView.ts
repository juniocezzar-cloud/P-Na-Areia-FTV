import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Scene } from "@babylonjs/core/scene";
import { PLAYER } from "../config/gameplay";
import { createPbr } from "../render/Materials";
import type { Lighting } from "../render/Lighting";
import type { PlayerState } from "./PlayerState";
import type { PlayerView } from "./PlayerView";

/**
 * Boneco provisório feito de formas básicas, com "animações" procedurais
 * (inclinar, levantar a perna, cabecear). Serve para testar a jogabilidade.
 */
export class CapsulePlayerView implements PlayerView {
  readonly root: TransformNode;
  private body: TransformNode;
  private torso: Mesh;
  private head: Mesh;
  private legL: TransformNode;
  private legR: TransformNode;
  private ring: Mesh;
  private shadowBlob: Mesh;
  private runPhase = 0;
  private shirtMat: ReturnType<typeof createPbr>;
  private shortsMat: ReturnType<typeof createPbr>;

  setColors(shirt: Color3, shorts: Color3, _look?: unknown): void {
    this.shirtMat.albedoColor = shirt.clone();
    this.shortsMat.albedoColor = shorts.clone();
  }

  /** Boneco simples: altura fixa de cada parte, um pouco à frente do corpo. */
  contactPoint(part: "pe" | "coxa" | "peito" | "ombro" | "cabeca"): { x: number; y: number; z: number } {
    const h = { pe: 0.45, coxa: 0.8, peito: 1.35, ombro: 1.45, cabeca: 1.85 }[part];
    const f = this.root.rotation.y, p = this.root.position;
    return { x: p.x + Math.sin(f) * 0.3, y: this.body.position.y + h, z: p.z + Math.cos(f) * 0.3 };
  }

  lookAt(): void { /* o boneco simples não vira a cabeça */ }

  constructor(scene: Scene, lighting: Lighting, color: Color3, name: string) {
    this.root = new TransformNode(`player_${name}`, scene);
    this.body = new TransformNode("body", scene);
    this.body.parent = this.root;

    const shirt = createPbr(scene, `shirt_${name}`, { color, roughness: 0.75 });
    this.shirtMat = shirt;
    const skin = createPbr(scene, `skin_${name}`, { color: new Color3(0.78, 0.56, 0.4), roughness: 0.6 });
    const shorts = createPbr(scene, `shorts_${name}`, { color: color.scale(0.45), roughness: 0.8 });
    this.shortsMat = shorts;

    const legLen = 0.85;
    this.torso = MeshBuilder.CreateCapsule("torso", { radius: PLAYER.radius, height: 0.85, tessellation: 12 }, scene);
    this.torso.position.y = legLen + 0.38;
    this.torso.material = shirt;
    this.torso.parent = this.body;

    this.head = MeshBuilder.CreateSphere("head", { diameter: 0.26, segments: 12 }, scene);
    this.head.position.y = PLAYER.height - 0.14;
    this.head.material = skin;
    this.head.parent = this.body;

    const makeLeg = (x: number) => {
      const pivot = new TransformNode("legPivot", scene);
      pivot.position.set(x, legLen, 0);
      pivot.parent = this.body;
      const leg = MeshBuilder.CreateCapsule("leg", { radius: 0.09, height: legLen, tessellation: 8 }, scene);
      leg.position.y = -legLen / 2;
      leg.material = shorts;
      leg.parent = pivot;
      const foot = MeshBuilder.CreateBox("foot", { width: 0.1, height: 0.06, depth: 0.22 }, scene);
      foot.position.set(0, -legLen + 0.03, 0.06);
      foot.material = skin;
      foot.parent = pivot;
      lighting.addShadowCaster(leg);
      return pivot;
    };
    this.legL = makeLeg(-0.12);
    this.legR = makeLeg(0.12);

    lighting.addShadowCaster(this.torso);
    lighting.addShadowCaster(this.head);

    // Anel de "jogador controlado"
    this.ring = MeshBuilder.CreateTorus("ring", { diameter: 0.95, thickness: 0.06, tessellation: 32 }, scene);
    const rm = new StandardMaterial(`ringMat_${name}`, scene);
    rm.emissiveColor = new Color3(1, 0.85, 0.2);
    rm.disableLighting = true;
    this.ring.material = rm;
    this.ring.position.y = 0.03;
    this.ring.parent = this.root;
    this.ring.isVisible = false;

    // Sombra simples (sempre visível, útil na qualidade baixa)
    this.shadowBlob = MeshBuilder.CreateDisc("blob", { radius: 0.35, tessellation: 20 }, scene);
    this.shadowBlob.rotation.x = Math.PI / 2;
    const bm = new StandardMaterial(`blobMat_${name}`, scene);
    bm.diffuseColor = Color3.Black();
    bm.disableLighting = true;
    bm.alpha = 0.25;
    this.shadowBlob.material = bm;
    this.shadowBlob.parent = this.root;
    this.shadowBlob.position.y = 0.01;
    if (lighting.shadows) this.shadowBlob.isVisible = false;

    for (const m of this.root.getChildMeshes()) m.isPickable = false;
  }

  sync(s: PlayerState, dt: number): void {
    this.root.position.set(s.x, 0, s.z);
    this.body.position.y = s.y;
    this.body.rotation.y = s.facing;
    this.shadowBlob.scaling.setAll(Math.max(0.5, 1 - s.y));

    // Animação procedural por estado
    const t = Math.min(1, s.animTime / 0.3);
    const pulse = Math.sin(t * Math.PI); // 0 -> 1 -> 0
    let legL = 0, legR = 0, lean = 0, headTilt = 0;
    switch (s.anim) {
      case "run":
      case "run_back":
      case "strafe_l":
      case "strafe_r": {
        const speed = Math.hypot(s.vx, s.vz);
        this.runPhase += dt * (6 + speed * 1.6);
        legL = Math.sin(this.runPhase) * 0.7;
        legR = -legL;
        lean = 0.12;
        break;
      }
      case "jump": legL = -0.3; legR = 0.2; break;
      case "touch_pe": legR = -1.1 * pulse; break;
      case "touch_coxa": legR = -1.4 * pulse; lean = -0.15 * pulse; break;
      case "touch_peito": lean = -0.45 * pulse; break;
      case "touch_cabeca": headTilt = 0.5 * pulse; lean = 0.35 * pulse; break;
      case "kick": legR = -1.6 * pulse; lean = -0.2 * pulse; break;
      case "shark": legR = -2.4 * pulse; legL = 0.4 * pulse; lean = -0.5 * pulse; break;
      case "celebrate": this.body.position.y = s.y + Math.abs(Math.sin(s.animTime * 9)) * 0.25; break;
      default: break;
    }
    this.legL.rotation.x = legL;
    this.legR.rotation.x = legR;
    this.body.rotation.x = lean;
    this.head.rotation.x = headTilt;

    if (this.ring.isVisible) this.ring.rotation.y += dt * 2;
  }

  setHighlighted(on: boolean): void {
    this.ring.isVisible = on;
  }

  dispose(): void {
    this.root.dispose();
  }
}
