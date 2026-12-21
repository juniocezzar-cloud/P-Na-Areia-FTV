import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { teamSide, type TeamId } from "../config/court";
import type { Vec3Like } from "../ball/BallState";

/** Direção (normalizada) do centro da quadra até a câmera panorâmica: de lado, ~29° acima, como na TV. */
const PANO_DIR = (() => { const y = 6.6, z = -12, l = Math.hypot(y, z); return { y: y / l, z: z / l }; })();
/** Quanto a panorâmica acompanha a bola no comprimento (m). */
const FOLLOW_MAX = 2;
/**
 * Enquadramento estilo transmissão: a linha de FUNDO (lado da arquibancada) ocupa a largura da tela
 * e a linha lateral de perto fica rente à parte de baixo. Os cantos de perto podem sair da tela.
 */
const FAR_LINE = { x: 9.4, z: 4.6 };
const NEAR_LINE_Z = -4.7;

export type CameraMode = "terceira" | "panoramica";

/**
 * Duas câmeras alternáveis:
 *  - terceira pessoa: atrás do jogador controlado, olhando para a rede;
 *  - panorâmica: vista lateral elevada, estilo transmissão de TV.
 * Uma só câmera física, que interpola suavemente entre os enquadramentos.
 */
export class CameraRig {
  readonly camera: UniversalCamera;
  mode: CameraMode = "panoramica";
  private pos = new Vector3();
  private look = new Vector3();
  private desiredPos = new Vector3();
  private desiredLook = new Vector3();
  private first = true;

  constructor(scene: Scene) {
    this.camera = new UniversalCamera("cam", new Vector3(-14, 4, 0), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 400;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;
  }

  toggle(): CameraMode {
    this.mode = this.mode === "terceira" ? "panoramica" : "terceira";
    return this.mode;
  }

  update(dt: number, team: TeamId, player: Vec3Like, ball: Vec3Like, aspect: number): void {
    const side = teamSide(team); // -1 time A
    if (this.mode === "terceira") {
      // Atrás do jogador, um pouco acima; acompanha parte do movimento da bola.
      const back = aspect < 1.5 ? 7 : 6;
      this.desiredPos.set(player.x + side * back, 3.4, player.z * 0.8 + ball.z * 0.1);
      this.desiredLook.set(
        player.x * 0.45 + ball.x * 0.25 - side * 3,
        1.3 + Math.min(ball.y, 6) * 0.12,
        player.z * 0.45 + ball.z * 0.35,
      );
      this.camera.fov = 0.95;
    } else {
      // Visão de transmissão: alta, lateral, com a quadra inteira e os 4 jogadores na tela.
      // Acompanha um pouco a bola no comprimento, sem perder a quadra de vista.
      const fov = aspect < 1.6 ? 0.9 : 0.8;
      const s = this.panoramicScale(aspect, fov);
      const follow = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, ball.x * 0.18 + player.x * 0.08));
      this.desiredPos.set(follow, PANO_DIR.y * s, 0.3 + PANO_DIR.z * s);
      this.desiredLook.set(follow, 0, 0.3);
      this.camera.fov = fov;
    }
    const k = this.first ? 1 : 1 - Math.exp(-dt * 5);
    this.first = false;
    Vector3.LerpToRef(this.pos, this.desiredPos, k, this.pos);
    Vector3.LerpToRef(this.look, this.desiredLook, k, this.look);
    this.camera.position.copyFrom(this.pos);
    this.camera.setTarget(this.look);
  }

  private fitAspect = -1;
  private fitScale = 15;

  /**
   * Distância da panorâmica para o formato da tela: a mais perto possível em que a linha de fundo
   * (com os jogadores em pé) cabe na largura, a linha de perto não passa da parte de baixo
   * e nada fica atrás do placar.
   */
  private panoramicScale(aspect: number, fov: number): number {
    if (Math.abs(aspect - this.fitAspect) < 0.01) return this.fitScale;
    const t = Math.tan(fov / 2);
    const f = { x: 0, y: -PANO_DIR.y, z: -PANO_DIR.z }; // frente (da câmera para o centro)
    // "cima" da câmera: o vertical do mundo sem a parte na direção da frente
    const d = f.y; let ux = -f.x * d, uy = 1 - f.y * d, uz = -f.z * d;
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const rx = f.y * uz - f.z * uy, ry = f.z * ux - f.x * uz, rz = f.x * uy - f.y * ux;
    const LOOK_Z = 0.3;
    const project = (x: number, y: number, z: number, sc: number): [number, number] | null => {
      const cx = x + f.x * sc, cy = y + f.y * sc, cz = z - LOOK_Z + f.z * sc;
      const depth = cx * f.x + cy * f.y + cz * f.z;
      if (depth <= 0.5) return null;
      // Babylon usa mão esquerda: a direita da tela é o oposto deste produto vetorial
      return [-(cx * rx + cy * ry + cz * rz) / depth / (t * aspect), (cx * ux + cy * uy + cz * uz) / depth / t];
    };
    const fits = (sc: number): boolean => {
      for (const x of [-FAR_LINE.x, FAR_LINE.x]) for (const y of [0, 2.2]) {
        const p = project(x, y, FAR_LINE.z, sc);
        if (!p || Math.abs(p[0]) > 0.98 || p[1] > 0.6) return false;
      }
      const near = project(0, 0, NEAR_LINE_Z, sc);
      return !!near && near[1] >= -0.9;
    };
    let lo = 5, hi = 60;
    for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    this.fitAspect = aspect;
    this.fitScale = hi;
    return hi;
  }

  /** Direção "frente" da câmera no chão (para converter o joystick). */
  groundForward(): { x: number; z: number } {
    const dx = this.look.x - this.pos.x, dz = this.look.z - this.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: dx / len, z: dz / len };
  }

  snap(): void {
    this.first = true;
  }
}
