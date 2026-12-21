import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { COURT } from "../config/court";
import type { QualityProfile } from "../core/Quality";
import type { Lighting } from "../render/Lighting";
import { createPbr } from "../render/Materials";

/**
 * Arena Pé Na Areia: arquibancadas com torcida, placas de publicidade, guarda-sóis,
 * coqueiros e cadeira do árbitro. Tudo com formas simples e mesclado para ficar leve.
 * Para trocar por um cenário modelado (glTF), substitua esta classe mantendo a quadra.
 */
const NAVY = "#06324a";
const ORANGE = "#f28c28";
const SAND = "#f4e4c1";

/** Textos das placas ao redor da quadra (troque pelos seus patrocinadores). */
export const BANNERS = [
  { text: "PÉ NA AREIA", sub: "FUTEVÔLEI", bg: NAVY, fg: "#ffffff", accent: ORANGE },
  { text: "ARENA PÉ NA AREIA", sub: "", bg: ORANGE, fg: "#ffffff", accent: NAVY },
  { text: "#PÉNAAREIA", sub: "FTV", bg: SAND, fg: NAVY, accent: ORANGE },
  { text: "SEM MÃOS", sub: "SÓ TALENTO", bg: NAVY, fg: ORANGE, accent: "#ffffff" },
];

export class Arena {
  readonly root: TransformNode;
  private crowd: Mesh | null = null;
  private crowdBase: Matrix[] = [];
  private crowdPhase: number[] = [];
  private crowdTime = 0;
  private excitement = 0;

  constructor(private scene: Scene, private quality: QualityProfile, lighting: Lighting) {
    this.root = new TransformNode("arena", scene);
    this.createBanners();
    this.createStands(lighting);
    this.createUmbrellas(lighting);
    this.createPalms(lighting);
    this.createRefereeChair(lighting);
  }

  /** Torcida comemora (pula mais) por alguns segundos. */
  cheer(): void {
    this.excitement = 2.5;
  }

  update(dt: number): void {
    if (!this.crowd) return;
    this.crowdTime += dt;
    this.excitement = Math.max(0, this.excitement - dt);
    // Atualiza a torcida a ~30 Hz para economizar.
    if (Math.floor(this.crowdTime * 30) === Math.floor((this.crowdTime - dt) * 30)) return;
    const amp = 0.03 + Math.min(1, this.excitement) * 0.22;
    const speed = 5 + this.excitement * 3;
    const m = new Matrix();
    for (let i = 0; i < this.crowdBase.length; i++) {
      const jump = Math.max(0, Math.sin(this.crowdTime * speed + this.crowdPhase[i])) * amp;
      m.copyFrom(this.crowdBase[i]);
      m.addTranslationFromFloats(0, jump, 0);
      this.crowd.thinInstanceSetMatrixAt(i, m, i === this.crowdBase.length - 1);
    }
  }

  private createBanners(): void {
    const tex = new DynamicTexture("bannerTex", { width: 1024, height: 512 }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    // 4 faixas empilhadas na mesma textura (atlas): cada placa usa uma faixa.
    BANNERS.forEach((b, i) => {
      const y = i * 128;
      ctx.fillStyle = b.bg;
      ctx.fillRect(0, y, 1024, 128);
      ctx.fillStyle = b.accent;
      ctx.fillRect(0, y, 1024, 10);
      ctx.fillRect(0, y + 118, 1024, 10);
      drawPalm(ctx, 70, y + 64, b.accent);
      drawPalm(ctx, 954, y + 64, b.accent);
      ctx.fillStyle = b.fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `900 ${b.sub ? 62 : 70}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.fillText(b.text, 512, y + (b.sub ? 54 : 66));
      if (b.sub) {
        ctx.font = `700 30px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
        ctx.fillStyle = b.accent;
        ctx.fillText(b.sub, 512, y + 98);
      }
    });
    tex.update();
    const mat = createPbr(this.scene, "bannerMat", { color: Color3.White(), roughness: 0.6, albedoTexture: tex });
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.25, 0.25, 0.25);

    // Placas ao redor da quadra, a ~3 m das linhas.
    const boardW = 4, boardH = 0.9;
    const xs = [-14, -10, -6, -2, 2, 6, 10, 14];
    const parts: Mesh[] = [];
    let k = 0;
    const add = (x: number, z: number, rotY: number) => {
      const p = MeshBuilder.CreatePlane("board", { width: boardW, height: boardH, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      const idx = k++ % BANNERS.length;
      // Ajusta as UVs para usar só a faixa da placa no atlas.
      const uvs = p.getVerticesData("uv")!;
      for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - (idx + 1 - uvs[i]) / BANNERS.length;
      p.setVerticesData("uv", uvs);
      p.position.set(x, boardH / 2 + 0.05, z);
      p.rotation.y = rotY;
      parts.push(p);
    };
    for (const x of xs) add(x, COURT.halfWidth + 3.2, 0);
    for (const x of xs) add(x, -(COURT.halfWidth + 3.2), Math.PI);
    for (const z of [-4, 0, 4]) { add(-(COURT.halfLength + 4), z, -Math.PI / 2); add(COURT.halfLength + 4, z, Math.PI / 2); }
    const boards = Mesh.MergeMeshes(parts, true, true)!;
    boards.name = "banners";
    boards.material = mat;
    boards.parent = this.root;
    boards.freezeWorldMatrix();
  }

  private createStands(lighting: Lighting): void {
    // Arquibancada no fundo (lado +z, o que aparece na câmera de transmissão).
    const rows = 7, rowH = 0.45, rowD = 0.85, width = 30;
    const z0 = COURT.halfWidth + 5;
    const steps: Mesh[] = [];
    for (let r = 0; r < rows; r++) {
      const b = MeshBuilder.CreateBox("step", { width, height: rowH * (r + 1), depth: rowD }, this.scene);
      b.position.set(0, (rowH * (r + 1)) / 2, z0 + r * rowD + rowD / 2);
      steps.push(b);
    }
    const stand = Mesh.MergeMeshes(steps, true, true)!;
    stand.material = createPbr(this.scene, "standMat", { color: new Color3(0.2, 0.3, 0.42), roughness: 0.7 });
    stand.receiveShadows = true;
    stand.parent = this.root;
    lighting.addShadowCaster(stand);

    // Toldo sobre a arquibancada
    const roof = MeshBuilder.CreateBox("roof", { width: width + 1, height: 0.12, depth: rows * rowD + 1.2 }, this.scene);
    roof.position.set(0, rows * rowH + 3.2, z0 + (rows * rowD) / 2 + 0.3);
    roof.rotation.x = -0.08;
    roof.material = createPbr(this.scene, "roofMat", { color: new Color3(0.95, 0.55, 0.15), roughness: 0.6 });
    roof.parent = this.root;
    for (const x of [-width / 2, -width / 4, 0, width / 4, width / 2]) {
      const pole = MeshBuilder.CreateCylinder("roofPole", { diameter: 0.12, height: rows * rowH + 3.2 }, this.scene);
      pole.position.set(x, (rows * rowH + 3.2) / 2, z0 + rows * rowD + 0.4);
      pole.material = createPbr(this.scene, "poleMat", { color: new Color3(0.85, 0.85, 0.85), roughness: 0.4, metallic: 0.2 });
      pole.parent = this.root;
    }

    // Torcida: um boneco simples repetido com instâncias "finas" (muito leve para a GPU).
    const fanCount = this.quality.level === "alta" ? 360 : this.quality.level === "media" ? 220 : 90;
    const body = MeshBuilder.CreateCapsule("fan", { radius: 0.2, height: 0.75, tessellation: 6, subdivisions: 1 }, this.scene);
    const head = MeshBuilder.CreateSphere("fanHead", { diameter: 0.24, segments: 4 }, this.scene);
    head.position.y = 0.5;
    const fan = Mesh.MergeMeshes([body, head], true)!;
    fan.name = "crowd";
    const fanMat = createPbr(this.scene, "fanMat", { color: Color3.White(), roughness: 0.8 });
    fan.material = fanMat;
    fan.parent = this.root;
    const shirts = ["#f28c28", "#ffffff", "#06324a", "#e74c3c", "#f1c40f", "#2ecc71", "#1b5fae", "#9b59b6", "#ffd8a8"];
    const matrices = new Float32Array(fanCount * 16);
    const colors = new Float32Array(fanCount * 4);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < fanCount; i++) {
      const r = Math.floor(rnd() * rows);
      const x = (rnd() - 0.5) * (width - 1);
      const y = rowH * (r + 1) + 0.38;
      const z = z0 + r * rowD + rowD * 0.45;
      const s = 0.9 + rnd() * 0.2;
      const m = Matrix.Compose(new Vector3(s, s, s), Quaternion.RotationYawPitchRoll((rnd() - 0.5) * 0.6 + Math.PI, 0, 0), new Vector3(x, y, z));
      m.copyToArray(matrices, i * 16);
      this.crowdBase.push(m);
      this.crowdPhase.push(rnd() * Math.PI * 2);
      const c = Color4.FromHexString(shirts[Math.floor(rnd() * shirts.length)] + "ff");
      colors.set([c.r, c.g, c.b, 1], i * 4);
    }
    fan.thinInstanceSetBuffer("matrix", matrices, 16, false);
    fan.thinInstanceSetBuffer("color", colors, 4, true);
    this.crowd = fan;
  }

  private createUmbrellas(lighting: Lighting): void {
    const spots: Array<[number, number, string]> = [
      [-16.5, -7, "#f28c28"], [16.5, -7, "#1b5fae"], [-16.5, 7.5, "#1b5fae"], [16.5, 7.5, "#f28c28"], [-20, 0, "#f1c40f"], [20, 0, "#f1c40f"],
    ];
    for (const [x, z, color] of spots) {
      const pole = MeshBuilder.CreateCylinder("umbPole", { diameter: 0.06, height: 2.4 }, this.scene);
      pole.position.set(x, 1.2, z);
      pole.material = createPbr(this.scene, "umbPoleMat", { color: new Color3(0.9, 0.9, 0.9), roughness: 0.5 });
      const top = MeshBuilder.CreateCylinder("umbTop", { diameterTop: 0, diameterBottom: 2.6, height: 0.6, tessellation: 10 }, this.scene);
      top.position.set(x, 2.55, z);
      top.material = createPbr(this.scene, `umb_${color}`, { color: Color3.FromHexString(color), roughness: 0.7 });
      for (const m of [pole, top]) { m.parent = this.root; lighting.addShadowCaster(m); m.freezeWorldMatrix(); }
    }
  }

  private createPalms(lighting: Lighting): void {
    const trunkMat = createPbr(this.scene, "trunkMat", { color: new Color3(0.45, 0.32, 0.2), roughness: 0.9 });
    const leafMat = createPbr(this.scene, "leafMat", { color: new Color3(0.18, 0.5, 0.2), roughness: 0.8 });
    leafMat.backFaceCulling = false;
    const spots: Array<[number, number, number]> = [[-22, 12, 7], [-18, 16, 8.5], [22, 13, 7.5], [18, 17, 9], [-26, 4, 6.5], [26, 5, 7], [0, 19, 9.5], [-9, 20, 8], [10, 21, 8.5]];
    const parts: Mesh[] = [];
    const leaves: Mesh[] = [];
    for (const [x, z, h] of spots) {
      const lean = (x > 0 ? -1 : 1) * 0.15;
      const trunk = MeshBuilder.CreateCylinder("trunk", { diameterTop: 0.22, diameterBottom: 0.38, height: h, tessellation: 8 }, this.scene);
      trunk.position.set(x + Math.sin(lean) * h / 2, h / 2, z);
      trunk.rotation.z = -lean;
      parts.push(trunk);
      const topX = x + Math.sin(lean) * h, topY = Math.cos(lean) * h;
      for (let i = 0; i < 7; i++) {
        const leaf = MeshBuilder.CreateBox("leaf", { width: 0.5, height: 0.04, depth: 3 }, this.scene);
        leaf.bakeTransformIntoVertices(Matrix.Translation(0, 0, 1.5)); // folha sai do topo do tronco
        const a = (i / 7) * Math.PI * 2;
        leaf.position.set(topX, topY - 0.1, z);
        leaf.rotation.y = a;
        leaf.rotation.x = 0.45;
        leaves.push(leaf);
      }
    }
    const trunks = Mesh.MergeMeshes(parts, true, true)!;
    trunks.material = trunkMat;
    const crowns = Mesh.MergeMeshes(leaves, true, true)!;
    crowns.material = leafMat;
    for (const m of [trunks, crowns]) { m.parent = this.root; lighting.addShadowCaster(m); m.freezeWorldMatrix(); }
  }

  private createRefereeChair(lighting: Lighting): void {
    const mat = createPbr(this.scene, "chairMat", { color: new Color3(0.95, 0.95, 0.95), roughness: 0.5 });
    const z = COURT.halfWidth + COURT.postOffset + 0.9;
    const parts: Mesh[] = [];
    for (const [dx, dz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
      const leg = MeshBuilder.CreateCylinder("chairLeg", { diameter: 0.06, height: 1.6 }, this.scene);
      leg.position.set(dx, 0.8, z + dz);
      parts.push(leg);
    }
    const seat = MeshBuilder.CreateBox("chairSeat", { width: 0.8, height: 0.08, depth: 0.8 }, this.scene);
    seat.position.set(0, 1.6, z);
    const back = MeshBuilder.CreateBox("chairBack", { width: 0.8, height: 0.6, depth: 0.06 }, this.scene);
    back.position.set(0, 1.95, z + 0.4);
    parts.push(seat, back);
    const chair = Mesh.MergeMeshes(parts, true, true)!;
    chair.material = mat;
    chair.parent = this.root;
    lighting.addShadowCaster(chair);
    chair.freezeWorldMatrix();
  }
}

/** Desenha um coqueirinho estilizado (logo da placa). */
function drawPalm(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 6, y + 40);
  ctx.quadraticCurveTo(x + 6, y + 5, x, y - 20);
  ctx.stroke();
  for (const a of [-2.6, -2, -1.2, -0.5, 0.1]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 20);
    ctx.quadraticCurveTo(x + Math.cos(a) * 25, y - 20 + Math.sin(a) * 25 - 10, x + Math.cos(a) * 42, y - 20 + Math.sin(a) * 42 + 8);
    ctx.stroke();
  }
  ctx.restore();
}
