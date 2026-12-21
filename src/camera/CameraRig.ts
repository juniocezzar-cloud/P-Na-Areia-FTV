import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { teamSide, type TeamId } from "../config/court";
import type { Vec3Like } from "../ball/BallState";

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
      const dist = aspect < 1.6 ? 14 : 11.8;
      const follow = Math.max(-3, Math.min(3, ball.x * 0.22 + player.x * 0.08));
      this.desiredPos.set(follow, 10.5, -dist);
      this.desiredLook.set(follow * 1.1, 0, 0.3);
      this.camera.fov = aspect < 1.6 ? 0.92 : 0.86;
    }
    const k = this.first ? 1 : 1 - Math.exp(-dt * 5);
    this.first = false;
    Vector3.LerpToRef(this.pos, this.desiredPos, k, this.pos);
    Vector3.LerpToRef(this.look, this.desiredLook, k, this.look);
    this.camera.position.copyFrom(this.pos);
    this.camera.setTarget(this.look);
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
