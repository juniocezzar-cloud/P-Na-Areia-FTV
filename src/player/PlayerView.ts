import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { PlayerState } from "./PlayerState";

/**
 * Representação visual de um jogador. A lógica do jogo só conversa com esta
 * interface; trocar o boneco simples pelo modelo glTF realista é trocar a
 * implementação (veja CapsulePlayerView e GltfPlayerView).
 */
export interface PlayerView {
  readonly root: TransformNode;
  /** Chamado a cada quadro com o estado atual do jogador. */
  sync(state: PlayerState, dt: number): void;
  setHighlighted(on: boolean): void;
  dispose(): void;
}
