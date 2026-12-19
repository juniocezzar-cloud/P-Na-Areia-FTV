import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { Scene } from "@babylonjs/core/scene";
import { COURT } from "../config/court";
import { BALL } from "../config/gameplay";
import type { QualityProfile } from "../core/Quality";
import type { Lighting } from "../render/Lighting";
import { createNetTexture, createPbr, createSandTexture } from "../render/Materials";

/**
 * Quadra: areia, linhas, rede e postes (visual + colisores do Havok).
 * Para trocar por um modelo glTF realista, carregue o modelo aqui e mantenha
 * os colisores (chão e rede) invisíveis como estão.
 */
export class Court {
  readonly root: TransformNode;
  readonly sand: Mesh;
  readonly netCollider: Mesh;

  constructor(scene: Scene, quality: QualityProfile, lighting: Lighting) {
    this.root = new TransformNode("court", scene);

    // Areia
    const sandTex = createSandTexture(scene, quality.sandTextureSize);
    sandTex.uScale = COURT.sandWidth / 3;
    sandTex.vScale = COURT.sandDepth / 3;
    this.sand = MeshBuilder.CreateGround("sand", { width: COURT.sandWidth, height: COURT.sandDepth }, scene);
    this.sand.material = createPbr(scene, "sandMat", { color: Color3.White(), roughness: 1, albedoTexture: sandTex });
    this.sand.receiveShadows = true;
    this.sand.parent = this.root;
    const sandAgg = new PhysicsAggregate(this.sand, PhysicsShapeType.BOX, {
      mass: 0, restitution: BALL.sandRestitution, friction: BALL.sandFriction,
    }, scene);
    sandAgg.body.setCollisionCallbackEnabled(false);

    // Mar ao fundo (só visual)
    const sea = MeshBuilder.CreateGround("sea", { width: 400, height: 200 }, scene);
    sea.position.set(0, -0.05, 115);
    sea.material = createPbr(scene, "seaMat", { color: new Color3(0.1, 0.45, 0.62), roughness: 0.25 });
    sea.parent = this.root;

    this.createLines(scene);
    this.netCollider = this.createNet(scene, lighting);

    for (const m of this.root.getChildMeshes()) m.freezeWorldMatrix();
  }

  private createLines(scene: Scene): void {
    const mat = createPbr(scene, "lineMat", { color: new Color3(0.1, 0.35, 0.8), roughness: 0.7 });
    const w = COURT.lineWidth;
    const y = 0.004;
    const make = (name: string, sx: number, sz: number, x: number, z: number) => {
      const l = MeshBuilder.CreateGround(name, { width: sx, height: sz }, scene);
      l.position.set(x, y, z);
      l.material = mat;
      l.receiveShadows = true;
      l.parent = this.root;
    };
    make("lineSideL", COURT.length + w, w, 0, -COURT.halfWidth);
    make("lineSideR", COURT.length + w, w, 0, COURT.halfWidth);
    make("lineEndA", w, COURT.width, -COURT.halfLength, 0);
    make("lineEndB", w, COURT.width, COURT.halfLength, 0);
  }

  private createNet(scene: Scene, lighting: Lighting): Mesh {
    const top = COURT.netHeight;
    const band = COURT.netBandHeight;

    // Malha
    const netTex = createNetTexture(scene);
    netTex.uScale = COURT.netWidth / 0.1;
    netTex.vScale = band / 0.1;
    const netMat = createPbr(scene, "netMat", { color: Color3.White(), roughness: 0.9, albedoTexture: netTex });
    netMat.useAlphaFromAlbedoTexture = true;
    netMat.transparencyMode = 1; // ALPHATEST: barato e sem problemas de ordenação
    netMat.alphaCutOff = 0.4;
    netMat.backFaceCulling = false;
    const net = MeshBuilder.CreatePlane("net", { width: COURT.netWidth, height: band, sideOrientation: Mesh.DOUBLESIDE }, scene);
    net.rotation.y = Math.PI / 2;
    net.position.set(0, top - band / 2, 0);
    net.material = netMat;
    net.parent = this.root;

    // Faixa branca superior e inferior
    const tapeMat = createPbr(scene, "tapeMat", { color: new Color3(0.95, 0.95, 0.95), roughness: 0.6 });
    for (const [name, y, h] of [["tapeTop", top - 0.035, 0.07], ["tapeBottom", top - band + 0.02, 0.04]] as const) {
      const t = MeshBuilder.CreateBox(name, { width: 0.02, height: h, depth: COURT.netWidth }, scene);
      t.position.set(0, y, 0);
      t.material = tapeMat;
      t.parent = this.root;
    }

    // Antenas (marcam o limite lateral da passagem da bola)
    const antMat = createPbr(scene, "antMat", { color: new Color3(0.9, 0.15, 0.15), roughness: 0.5 });
    for (const z of [-COURT.halfWidth, COURT.halfWidth]) {
      const a = MeshBuilder.CreateCylinder("antenna", { diameter: 0.025, height: 1.8 }, scene);
      a.position.set(0, top - band + 0.9, z);
      a.material = antMat;
      a.parent = this.root;
    }

    // Postes
    const postMat = createPbr(scene, "postMat", { color: new Color3(0.75, 0.75, 0.78), roughness: 0.35, metallic: 0.8 });
    for (const z of [-(COURT.halfWidth + COURT.postOffset), COURT.halfWidth + COURT.postOffset]) {
      const p = MeshBuilder.CreateCylinder("post", { diameter: 0.1, height: COURT.postHeight }, scene);
      p.position.set(0, COURT.postHeight / 2, z);
      p.material = postMat;
      p.parent = this.root;
      lighting.addShadowCaster(p);
      new PhysicsAggregate(p, PhysicsShapeType.CYLINDER, { mass: 0, restitution: 0.4 }, scene);
    }

    // Colisor invisível da rede (mais grosso que a rede para a bola não atravessar em chutes fortes)
    const collider = MeshBuilder.CreateBox("netCollider", { width: 0.3, height: band, depth: COURT.netWidth }, scene);
    collider.position = new Vector3(0, top - band / 2, 0);
    collider.isVisible = false;
    collider.parent = this.root;
    new PhysicsAggregate(collider, PhysicsShapeType.BOX, { mass: 0, restitution: BALL.netRestitution, friction: 0.6 }, scene);
    return collider;
  }
}
