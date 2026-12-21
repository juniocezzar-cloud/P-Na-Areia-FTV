import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { BodyPart, PlayerState } from "./PlayerState";

/**
 * Representação visual de um jogador. A lógica do jogo só conversa com esta
 * interface; trocar o boneco simples pelo modelo glTF realista é trocar a
 * implementação (veja CapsulePlayerView e GltfPlayerView).
 */
export interface UniformLook {
  trim?: Color3;
  /** Nome das texturas em assets/uniformes/. */
  kit?: string;
}

export interface PlayerView {
  readonly root: TransformNode;
  /** Chamado a cada quadro com o estado atual do jogador. */
  sync(state: PlayerState, dt: number): void;
  setHighlighted(on: boolean): void;
  /** Cores do uniforme (camisa e short) e, se houver, estampa, acabamento e modelo da camisa. */
  setColors(shirt: Color3, shorts: Color3, look?: UniformLook): void;
  /** Ponto (mundo) onde a bola encosta na parte do corpo, na pose atual. */
  contactPoint(part: BodyPart): { x: number; y: number; z: number };
  /** Ponto que a cabeça acompanha (a bola); null = olha para a frente. */
  lookAt(target: { x: number; y: number; z: number } | null): void;
  dispose(): void;
}
