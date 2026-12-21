import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";

/** Cor de cada dupla nos alvos (segue o uniforme escolhido). */
export const TEAM_COLORS = [new Color3(1, 0.55, 0.12), new Color3(0.25, 0.6, 1)];

function flatMat(scene: Scene, name: string, alpha: number): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.White();
  m.alpha = alpha;
  m.backFaceCulling = false;
  return m;
}

/**
 * Alvo no chão mostrando onde a bola vai cair. A cor indica o lado (laranja = sua
 * quadra, azul = adversário) e o anel interno encolhe até o momento da queda:
 * quando ele fecha, a bola chegou.
 */
export class LandingMarker {
  private root: TransformNode;
  private outer: Mesh;
  private inner: Mesh;
  private dot: Mesh;
  private mats: StandardMaterial[];
  private pulse = 0;

  constructor(scene: Scene) {
    this.root = new TransformNode("landing", scene);
    const mOuter = flatMat(scene, "landOuter", 0.85);
    const mInner = flatMat(scene, "landInner", 0.9);
    const mDot = flatMat(scene, "landDot", 0.45);
    this.mats = [mOuter, mInner, mDot];
    this.outer = MeshBuilder.CreateTorus("landOuter", { diameter: 0.9, thickness: 0.07, tessellation: 40 }, scene);
    this.inner = MeshBuilder.CreateTorus("landInner", { diameter: 0.9, thickness: 0.05, tessellation: 40 }, scene);
    this.dot = MeshBuilder.CreateDisc("landDot", { radius: 0.2, tessellation: 24 }, scene);
    this.dot.rotation.x = Math.PI / 2;
    this.outer.material = mOuter;
    this.inner.material = mInner;
    this.dot.material = mDot;
    for (const m of [this.outer, this.inner, this.dot]) {
      m.parent = this.root;
      m.isPickable = false;
      m.scaling.y = 0.15;
    }
    this.dot.scaling.y = 1;
    this.root.position.y = 0.02;
    this.root.setEnabled(false);
  }

  /** Mostra o alvo em (x, z), faltando `t` segundos para a bola cair. */
  show(x: number, z: number, t: number, dt: number): void {
    this.root.setEnabled(true);
    this.root.position.x = x;
    this.root.position.z = z;
    const color = TEAM_COLORS[x < 0 ? 0 : 1];
    for (const m of this.mats) m.emissiveColor = color;
    // Anel interno: do tamanho de 3x o externo (longe) até 0 (bola chegando)
    const s = Math.min(3, 0.15 + t * 1.6);
    this.inner.scaling.x = this.inner.scaling.z = s;
    this.pulse += dt * 6;
    const p = 1 + Math.sin(this.pulse) * 0.06;
    this.outer.scaling.x = this.outer.scaling.z = p;
  }

  hide(): void {
    this.root.setEnabled(false);
  }
}

/** Mira: mostra na quadra adversária para onde o seu golpe vai, conforme o joystick. */
export class AimMarker {
  private root: TransformNode;
  private ring: Mesh;
  private cross: Mesh[];
  private mat: StandardMaterial;
  private spin = 0;

  constructor(scene: Scene) {
    this.root = new TransformNode("aim", scene);
    this.mat = flatMat(scene, "aimMat", 0.8);
    this.mat.emissiveColor = new Color3(1, 0.92, 0.3);
    this.ring = MeshBuilder.CreateTorus("aimRing", { diameter: 0.7, thickness: 0.05, tessellation: 32 }, scene);
    this.ring.scaling.y = 0.15;
    this.ring.material = this.mat;
    this.ring.parent = this.root;
    this.cross = [0, 1].map((i) => {
      const b = MeshBuilder.CreateBox(`aimCross${i}`, { width: 0.9, height: 0.01, depth: 0.05 }, scene);
      b.rotation.y = i * Math.PI / 2;
      b.material = this.mat;
      b.parent = this.root;
      return b;
    });
    [this.ring, ...this.cross].forEach((m) => (m.isPickable = false));
    this.root.position.y = 0.03;
    this.root.setEnabled(false);
  }

  show(x: number, z: number, kind: "attack" | "pingo", dt: number): void {
    this.root.setEnabled(true);
    this.root.position.x += (x - this.root.position.x) * Math.min(1, dt * 14);
    this.root.position.z += (z - this.root.position.z) * Math.min(1, dt * 14);
    this.mat.emissiveColor = kind === "pingo" ? new Color3(0.8, 0.5, 1) : new Color3(1, 0.92, 0.3);
    this.spin += dt * 1.5;
    this.root.rotation.y = this.spin;
  }

  hide(): void {
    this.root.setEnabled(false);
  }
}
