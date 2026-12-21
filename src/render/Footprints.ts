import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Marcas na areia (pegadas e o buraco da bola). Usa um "anel" de instâncias:
 * as mais antigas são reaproveitadas, então o custo é fixo.
 */
export class Footprints {
  private mesh: Mesh;
  private matrices: Float32Array;
  private next = 0;
  private dirty = false;
  private lastPos = new Map<number, { x: number; z: number; left: boolean }>();
  private readonly tmp = new Matrix();

  constructor(scene: Scene, private capacity: number) {
    this.mesh = MeshBuilder.CreateDisc("footprint", { radius: 0.5, tessellation: 10 }, scene);
    this.mesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2));
    const mat = new StandardMaterial("footMat", scene);
    mat.diffuseColor = new Color3(0.55, 0.42, 0.28);
    mat.specularColor = Color3.Black();
    mat.alpha = 0.35;
    mat.zOffset = -2;
    this.mesh.material = mat;
    this.mesh.isPickable = false;
    this.matrices = new Float32Array(capacity * 16);
    // começam escondidas (escala zero)
    this.mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
  }

  /** Chame a cada quadro para cada jogador no chão: deixa uma pegada a cada passada. */
  track(id: number, x: number, z: number, facing: number, onGround: boolean, speed: number): void {
    const last = this.lastPos.get(id);
    if (!last) { this.lastPos.set(id, { x, z, left: false }); return; }
    if (!onGround || speed < 1) return;
    if (Math.hypot(x - last.x, z - last.z) < 0.55) return;
    last.left = !last.left;
    last.x = x; last.z = z;
    const side = last.left ? -0.11 : 0.11;
    const px = x + Math.cos(facing) * side, pz = z - Math.sin(facing) * side;
    this.add(px, pz, facing, 0.085, 0.14);
  }

  /** Marca maior onde a bola bateu. */
  ballMark(x: number, z: number): void {
    this.add(x, z, 0, 0.16, 0.16);
  }

  /** Areia "rastelada": apaga todas as marcas. */
  clear(): void {
    this.matrices.fill(0);
    this.dirty = true;
    this.lastPos.clear();
  }

  private add(x: number, z: number, rot: number, sx: number, sz: number): void {
    Matrix.ComposeToRef(new Vector3(sx, 1, sz), Quaternion.RotationAxis(Vector3.Up(), rot), new Vector3(x, 0.006, z), this.tmp);
    this.tmp.copyToArray(this.matrices, this.next * 16);
    this.next = (this.next + 1) % this.capacity;
    this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.thinInstanceBufferUpdated("matrix");
  }
}
