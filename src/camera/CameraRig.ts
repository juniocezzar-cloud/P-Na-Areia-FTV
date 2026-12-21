import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { teamSide, type TeamId } from "../config/court";
import type { Vec3Like } from "../ball/BallState";

/** Direção (normalizada) do centro da quadra até a câmera panorâmica: alta e de lado. */
const PANO_DIR = (() => { const y = 10.5, z = -11.8, l = Math.hypot(y, z); return { y: y / l, z: z / l }; })();
/** Quanto a panorâmica acompanha a bola no comprimento (m). Pouco, para nunca cortar a outra quadra. */
const FOLLOW_MAX = 1.2;
/** Meia quadra com folga para as linhas e os jogadores fora dela (m). */
const COURT_FIT = { x: 9.6, z: 5.0 };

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

  /**
   * Borda direita livre da tela, de -1 a 1 (1 = tela toda). No celular os botões ocupam a direita,
   * então a panorâmica desloca a quadra para a esquerda para nada ficar escondido atrás deles.
   */
  setSafeRight(ndc: number): void {
    const v = Math.max(0.2, Math.min(1, ndc));
    if (Math.abs(v - this.safeRight) > 0.01) { this.safeRight = v; this.fitAspect = -1; }
  }
  private safeRight = 1;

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
      const fov = aspect < 1.6 ? 0.92 : 0.86;
      const s = this.panoramicScale(aspect, fov);
      const follow = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, ball.x * 0.12 + player.x * 0.05)) + this.fitShift;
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
  private fitScale = 15.8;
  private fitShift = 0;

  /**
   * Distância da câmera panorâmica para caber a quadra INTEIRA (as duas metades, com folga e
   * os jogadores em pé) em qualquer formato de tela, sem passar por baixo do placar.
   */
  private panoramicScale(aspect: number, fov: number): number {
    if (Math.abs(aspect - this.fitAspect) < 0.01) return this.fitScale;
    const t = Math.tan(fov / 2);
    const f = { x: 0, y: -PANO_DIR.y, z: -PANO_DIR.z }; // frente (da câmera para o centro)
    // "cima" da câmera: o vertical do mundo sem a parte na direção da frente
    const d = f.y; let ux = -f.x * d, uy = 1 - f.y * d, uz = -f.z * d;
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const rx = f.y * uz - f.z * uy, ry = f.z * ux - f.x * uz, rz = f.x * uy - f.y * ux;
    const hx = COURT_FIT.x + FOLLOW_MAX, hz = COURT_FIT.z;
    const pts: [number, number, number][] = [];
    for (const x of [-hx, hx]) for (const z of [-hz, hz]) for (const y of [0, 2.4]) pts.push([x, y, z - 0.3]);
    const xr = this.safeRight - 0.03, xl = -0.96;
    const fits = (sc: number, shift: number): boolean => {
      for (const [x, y, z] of pts) {
        // ponto relativo à câmera (que fica em centro - f * sc, deslocada `shift` no comprimento)
        const cx = x - shift + f.x * sc, cy = y + f.y * sc, cz = z + f.z * sc;
        const depth = cx * f.x + cy * f.y + cz * f.z;
        if (depth <= 0.5) return false;
        // Babylon usa mão esquerda: a direita da tela é o oposto deste produto vetorial
        const sx = -(cx * rx + cy * ry + cz * rz) / depth / (t * aspect);
        const sy = (cx * ux + cy * uy + cz * uz) / depth / t;
        if (sx > xr || sx < xl || sy > 0.6 || sy < -0.97) return false;
      }
      return true;
    };
    // Procura o deslocamento lateral que deixa a câmera mais perto (quadra maior na tela).
    let best = 60, bestShift = 0;
    for (let i = 0; i <= 24; i++) {
      const shift = i * 0.25;
      let lo = 6, hi = 60;
      if (!fits(hi, shift)) continue;
      for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (fits(m, shift)) hi = m; else lo = m; }
      if (hi < best - 0.01) { best = hi; bestShift = shift; }
    }
    this.fitAspect = aspect;
    this.fitScale = best;
    this.fitShift = bestShift;
    return best;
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
