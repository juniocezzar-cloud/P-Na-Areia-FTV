import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsMotionType, PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { Scene } from "@babylonjs/core/scene";
import { BALL } from "../config/gameplay";
import { createPbr } from "../render/Materials";
import type { Lighting } from "../render/Lighting";
import type { BallSnapshot, Vec3Like } from "./BallState";

/**
 * Bola com corpo dinâmico do Havok (gravidade, quique, colisão com a rede).
 * Os toques dos jogadores não são colisões físicas: a lógica de jogo calcula
 * a velocidade de saída e chama `launch()`. Isso deixa o controle preciso
 * e facilita sincronizar a bola no multiplayer.
 */
export class Ball {
  readonly mesh: Mesh;
  private readonly aggregate: PhysicsAggregate;
  private readonly marker: Mesh;
  private held = true;
  private readonly tmpV = new Vector3();
  private teleportPending = false;

  constructor(scene: Scene, lighting: Lighting) {
    this.mesh = MeshBuilder.CreateSphere("ball", { diameter: BALL.radius * 2, segments: 16 }, scene);
    this.mesh.material = createPbr(scene, "ballMat", {
      color: Color3.White(), roughness: 0.45, albedoTexture: createBallTexture(scene),
    });
    this.mesh.position.set(0, 1, 0);
    lighting.addShadowCaster(this.mesh);

    this.aggregate = new PhysicsAggregate(this.mesh, PhysicsShapeType.SPHERE, {
      mass: BALL.mass, restitution: 0.5, friction: 0.6,
    }, scene);
    this.aggregate.body.setLinearDamping(BALL.linearDamping);
    this.aggregate.body.setAngularDamping(0.3);

    // Marcador no chão sob a bola: ajuda muito a ler a profundidade no celular.
    this.marker = MeshBuilder.CreateDisc("ballMarker", { radius: 0.22, tessellation: 24 }, scene);
    this.marker.rotation.x = Math.PI / 2;
    const mm = new StandardMaterial("markerMat", scene);
    mm.diffuseColor = Color3.Black();
    mm.disableLighting = true;
    mm.alpha = 0.35;
    this.marker.material = mm;
    this.marker.isPickable = false;

    scene.onAfterPhysicsObservable.add(() => {
      if (this.teleportPending) {
        this.teleportPending = false;
        if (!this.held) this.aggregate.body.disablePreStep = true;
      }
    });
    this.hold(this.mesh.position);
  }

  get position(): Vector3 {
    return this.mesh.position;
  }

  get velocity(): Vector3 {
    if (this.held) return this.tmpV.setAll(0);
    this.aggregate.body.getLinearVelocityToRef(this.tmpV);
    return this.tmpV;
  }

  get isHeld(): boolean {
    return this.held;
  }

  /** Segura a bola parada num ponto (antes do saque). */
  hold(p: Vec3Like): void {
    const body = this.aggregate.body;
    this.held = true;
    body.setMotionType(PhysicsMotionType.ANIMATED);
    body.disablePreStep = false;
    body.setLinearVelocity(Vector3.Zero());
    body.setAngularVelocity(Vector3.Zero());
    this.mesh.position.set(p.x, p.y, p.z);
  }

  /** Lança a bola de `from` com velocidade `v` (toque, saque, ataque). */
  launch(from: Vec3Like, v: Vec3Like, spin = 0): void {
    const body = this.aggregate.body;
    this.mesh.position.set(from.x, from.y, from.z);
    if (this.held) body.setMotionType(PhysicsMotionType.DYNAMIC);
    this.held = false;
    body.disablePreStep = false; // sincroniza a posição nova no próximo passo
    this.teleportPending = true;
    body.setLinearVelocity(new Vector3(v.x, v.y, v.z));
    body.setAngularVelocity(new Vector3(spin * v.z, 0, -spin * v.x));
  }

  /** Mantém o marcador de chão alinhado à bola. */
  updateVisuals(): void {
    const p = this.mesh.position;
    this.marker.position.set(p.x, 0.012, p.z);
    const s = Math.max(0.35, 1 - p.y / 8);
    this.marker.scaling.setAll(s);
    (this.marker.material as StandardMaterial).alpha = 0.15 + 0.25 * s;
  }

  snapshot(): BallSnapshot {
    const p = this.mesh.position, v = this.velocity;
    return { p: [p.x, p.y, p.z], v: [v.x, v.y, v.z], held: this.held };
  }
}

/** Bola amarela e azul (cores clássicas), desenhada por código. */
function createBallTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("ballTex", { width: 256, height: 128 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#f2c500";
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#1b5fae";
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.ellipse(i * 48 + 10, 64, 14, 70, 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update();
  return tex;
}
