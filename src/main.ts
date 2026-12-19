import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Color4 } from "@babylonjs/core/Maths/math.color";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.5, 0.75, 0.95, 1);
engine.runRenderLoop(() => scene.render());
window.addEventListener("resize", () => engine.resize());
