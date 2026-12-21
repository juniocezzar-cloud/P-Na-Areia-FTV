import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Ball } from "../ball/Ball";
import { TeamAI } from "../ai/TeamAI";
import { CameraRig } from "../camera/CameraRig";
import { COURT, teamSide, type TeamId } from "../config/court";
import { PLAYER, type Difficulty } from "../config/gameplay";
import { Court } from "../court/Court";
import { InputManager } from "../input/InputManager";
import { KeyboardInput } from "../input/KeyboardInput";
import { TouchInput, isTouchDevice } from "../input/TouchInput";
import { FAULT_TEXT, MatchRules } from "../match/MatchRules";
import { CapsulePlayerView } from "../player/CapsulePlayerView";
import { emptyCommand, type PlayerCommand } from "../player/PlayerCommand";
import { faceTowards, setAnim, updatePlayer } from "../player/PlayerController";
import { createPlayerState, type PlayerState } from "../player/PlayerState";
import type { PlayerView } from "../player/PlayerView";
import { ballInReach, planServe, planTouch, type Fundamental } from "../player/Skills";
import { predictAtHeight } from "../ball/BallState";
import { Lighting } from "../render/Lighting";
import type { InputSource } from "../input/InputState";
import { Hud } from "../ui/Hud";
import { canFullscreen } from "../ui/MobileFixes";
import { enterFullscreenLandscape } from "../ui/Overlays";
import { enableHavok } from "./Physics";
import type { QualityProfile } from "./Quality";
import { createRng } from "./Random";

const FUNDAMENTAL_TEXT: Record<Fundamental, string> = {
  saque: "Saque", recepcao: "Recepção", levantada: "Levantada", passe_por_cima: "Passou", ataque: "Ataque",
};
const PART_TEXT = { pe: "pé", coxa: "coxa", peito: "peito", cabeca: "cabeça" } as const;

export interface MatchOptions {
  target: 12 | 18;
  difficulty: Difficulty;
}

/**
 * Orquestra tudo: cena, física, quadra, bola, jogadores, entrada, IA, regras,
 * câmera e HUD. Neste modo local, também faz o papel de "host" da partida.
 */
export class Game {
  engine!: Engine;
  scene!: Scene;
  private lighting!: Lighting;
  private ball!: Ball;
  private cameraRig!: CameraRig;
  private input!: InputManager;
  private touchInput: TouchInput | null = null;
  private hud!: Hud;
  readonly rules = new MatchRules();
  private rng = createRng();
  private players: PlayerState[] = [];
  private views: PlayerView[] = [];
  private commands = new Map<number, PlayerCommand>();
  private ais: TeamAI[] = [];
  private controlledId = 0;
  private manualSwitchLock = false;
  private running = false;
  private fpsAvg = 60;
  private lowFpsTime = 0;
  private pixelRatio = 1;
  onGameOver: (won: boolean, score: [number, number]) => void = () => {};
  onMenu: () => void = () => {};
  paused = () => false;
  /** Modo de demonstração/teste: a IA também joga pela sua dupla (?autoplay na URL). */
  autoplay = new URLSearchParams(location.search).has("autoplay");

  constructor(private canvas: HTMLCanvasElement, private uiRoot: HTMLElement, readonly quality: QualityProfile) {}

  async init(): Promise<void> {
    const q = this.quality;
    this.engine = new Engine(this.canvas, q.antialias, {
      adaptToDeviceRatio: false,
      powerPreference: "high-performance",
      stencil: true,
      preserveDrawingBuffer: false,
    }, false);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    this.engine.setHardwareScalingLevel(1 / this.pixelRatio);

    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClearDepthAndStencil = true;
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.004;
    this.scene.fogColor = new Color3(0.82, 0.9, 0.97);

    await enableHavok(this.scene);

    this.lighting = new Lighting(this.scene, q);
    new Court(this.scene, q, this.lighting);
    this.ball = new Ball(this.scene, this.lighting);
    this.cameraRig = new CameraRig(this.scene);

    // Jogadores: 0 e 1 = sua dupla (laranja), 2 e 3 = CPU (azul)
    const defs: Array<[TeamId, 0 | 1, string, Color3]> = [
      [0, 0, "Você", new Color3(0.95, 0.5, 0.12)],
      [0, 1, "Parceiro", new Color3(0.95, 0.68, 0.2)],
      [1, 0, "CPU 1", new Color3(0.12, 0.38, 0.75)],
      [1, 1, "CPU 2", new Color3(0.2, 0.55, 0.85)],
    ];
    defs.forEach(([team, slot, name, color], id) => {
      this.players.push(createPlayerState(id, team, slot, name));
      this.views.push(new CapsulePlayerView(this.scene, this.lighting, color, name));
      this.commands.set(id, emptyCommand());
    });

    // Entrada
    const sources: InputSource[] = [new KeyboardInput()];
    if (isTouchDevice()) {
      this.touchInput = new TouchInput(this.uiRoot);
      sources.push(this.touchInput);
    }
    this.input = new InputManager(sources);

    this.hud = new Hud(this.uiRoot, () => this.cameraRig.toggle(), () => this.onMenu(),
      isTouchDevice() && canFullscreen() ? () => void enterFullscreenLandscape() : null);
    this.setPlaying(false);

    this.bindRuleEvents();
    this.placeForServe();

    this.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 1 / 20);
      this.update(dt);
    });
    this.engine.runRenderLoop(() => this.scene.render());
    window.addEventListener("resize", () => this.engine.resize());
  }

  start(opts: MatchOptions): void {
    this.ais = [new TeamAI(0, "normal", this.rng), new TeamAI(1, opts.difficulty, this.rng)];
    this.controlledId = 0;
    this.manualSwitchLock = false;
    this.rules.start(opts.target, 0);
    this.cameraRig.snap();
    this.setPlaying(true);
  }

  stop(): void {
    this.running = false;
    this.rules.phase = "aguardando";
    this.setPlaying(false);
  }

  private setPlaying(on: boolean): void {
    this.running = on;
    this.hud.show(on);
    this.input.setEnabled(on);
  }

  private bindRuleEvents(): void {
    const ev = this.rules.events;
    ev.on("serveReady", () => this.placeForServe());
    ev.on("point", ({ winner, reason }) => {
      const who = winner === 0 ? "Ponto seu!" : "Ponto da CPU";
      this.hud.toast(`${FAULT_TEXT[reason]}<br><small>${who}</small>`, 2);
      for (const p of this.players) if (p.team === winner) setAnim(p, "celebrate");
    });
    ev.on("touch", () => { this.manualSwitchLock = false; });
    ev.on("gameOver", ({ winner, score }) => {
      this.setPlaying(false);
      this.onGameOver(winner === 0, score);
    });
  }

  /** Posiciona todo mundo para o saque e coloca a bola no pé do sacador. */
  private placeForServe(): void {
    const team = this.rules.servingTeam;
    const slot = this.rules.server[team];
    const spot = this.rules.serverSpot(team);
    for (const p of this.players) {
      const side = teamSide(p.team);
      p.vx = p.vy = p.vz = 0; p.y = 0; p.onGround = true;
      p.pendingAction = null; p.locked = false;
      setAnim(p, "idle");
      if (p.team === team && p.slot === slot) {
        p.x = spot.x; p.z = spot.z; p.locked = true;
      } else if (p.team === team) {
        p.x = side * 2.5; p.z = -spot.z;
      } else {
        p.x = side * 5.5; p.z = p.slot === 0 ? -2.2 : 2.2;
      }
      faceTowards(p, 0, p.z);
    }
    const server = this.players.find((p) => p.team === team && p.slot === slot)!;
    if (team === 0) this.controlledId = server.id;
    this.ball.hold({ x: server.x - teamSide(team) * 0.35, y: 0.11, z: server.z });
  }

  private update(dt: number): void {
    const raw = this.input.poll();
    if (!this.running || this.paused()) {
      this.syncViews(dt);
      this.cameraUpdate(dt);
      return;
    }

    if (raw.toggleCamera) this.cameraRig.toggle();
    if (raw.switchPlayer && this.rules.phase !== "saque") {
      this.controlledId = this.controlledId === 0 ? 1 : 0;
      this.manualSwitchLock = true;
    }
    this.autoSwitch();

    // Comando do jogador humano
    const human = this.commands.get(this.controlledId)!;
    const fwd = this.cameraRig.groundForward();
    InputManager.toCommand(raw, fwd.x, fwd.z, human);

    // IA (inclui o seu parceiro)
    const ball = this.ball.position, bv = this.ball.velocity;
    for (const ai of this.ais) {
      ai.update(dt, this.players, ai.team === 0 && !this.autoplay ? this.controlledId : null, ball, bv, this.rules, this.players, this.commands);
    }

    for (const p of this.players) updatePlayer(p, this.commands.get(p.id)!, dt);

    if (this.rules.phase === "saque") this.handleServe(human);
    else if (this.rules.phase === "jogo") this.handleContacts(human);

    this.rules.update(dt, this.ball.position, this.ball.velocity.y);

    this.syncViews(dt);
    this.cameraUpdate(dt);
    this.trackPerformance(dt);
    this.hud.update(this.rules.snapshot(), dt, this.fpsAvg, this.quality.level);
  }

  private handleServe(human: PlayerCommand): void {
    const team = this.rules.servingTeam;
    const server = this.players.find((p) => p.team === team && p.slot === this.rules.server[team])!;
    const side = teamSide(team);
    server.x = this.rules.serverSpot(team).x;
    faceTowards(server, 0, server.z * 0.5);
    this.ball.hold({ x: server.x - side * 0.35, y: 0.11, z: server.z });
    if (!server.pendingAction) return;

    server.pendingAction = null;
    const isHuman = server.id === this.controlledId && team === 0 && !this.autoplay;
    const aimZ = isHuman ? human.moveZ : this.ais[team].decisions.get(server.id)?.aimZ ?? 0;
    const err = isHuman ? 0.8 : this.ais[team].errorScale;
    const from = { x: server.x - side * 0.35, y: 0.25, z: server.z };
    const res = planServe(team, from, aimZ, err, this.rng);
    this.ball.launch(from, res.velocity, res.spin);
    setAnim(server, "kick");
    server.locked = false;
    server.cooldown = PLAYER.actionCooldown;
    this.rules.onServe(server.id, from.x);
  }

  private handleContacts(human: PlayerCommand): void {
    const ball = this.ball.position;
    for (const p of this.players) {
      if (!p.pendingAction || p.cooldown > 0) continue;
      const rel = ballInReach(p, ball);
      if (rel === null) continue;

      const action = p.pendingAction;
      p.pendingAction = null;
      p.cooldown = PLAYER.actionCooldown;
      const before = this.rules.touchesBefore(p.team);
      const legal = this.rules.onTouch(p.id, p.team);
      const partner = this.players.find((o) => o.team === p.team && o.id !== p.id)!;
      const isHuman = p.id === this.controlledId && p.team === 0 && !this.autoplay;
      const decision = this.ais[p.team].decisions.get(p.id);
      // Mira do humano: a direção do joystick no momento do toque (em coordenadas do mundo).
      const aimZ = isHuman ? human.moveZ : decision?.aimZ ?? 0;
      const towardOpp = isHuman ? human.moveX * -teamSide(p.team) : 0;
      const res = planTouch(p, ball, action, {
        teamTouches: before,
        partner,
        aimZ,
        aimDepth: isHuman ? 0.55 + towardOpp * 0.4 : decision?.aimDepth,
        errorScale: isHuman ? 0.85 : this.ais[p.team].errorScale,
        rng: this.rng,
      });
      this.ball.launch(ball, res.velocity, res.spin);
      setAnim(p, res.anim);
      faceTowards(p, ball.x, ball.z);
      if (legal && p.team === 0) this.hud.toast(`${FUNDAMENTAL_TEXT[res.fundamental]} <small>(${PART_TEXT[res.part]})</small>`, 0.7);
      break; // um toque por quadro
    }
  }

  /** Controle troca para o jogador da sua dupla mais perto de onde a bola vai chegar. */
  private autoSwitch(): void {
    if (this.rules.phase !== "jogo" || this.manualSwitchLock) return;
    const mine = this.players.filter((p) => p.team === 0);
    const current = mine.find((p) => p.id === this.controlledId)!;
    const other = mine.find((p) => p.id !== this.controlledId)!;
    // Quem acabou de tocar não pode tocar de novo: passa o controle para o outro.
    if (this.rules.touchTeam === 0 && this.rules.lastToucher === current.id && this.rules.touches < 3) {
      this.controlledId = other.id;
      return;
    }
    const pred = predictAtHeight(this.ball.position, this.ball.velocity, 1.0);
    if (!pred || pred.x > 0 || pred.x < -(COURT.halfLength + 3)) return;
    if (!this.rules.canTouch(other.id, 0)) return;
    const dCur = Math.hypot(current.x - pred.x, current.z - pred.z);
    const dOther = Math.hypot(other.x - pred.x, other.z - pred.z);
    if (dOther + 0.8 < dCur) this.controlledId = other.id;
  }

  private syncViews(dt: number): void {
    this.players.forEach((p, i) => {
      this.views[i].sync(p, dt);
      this.views[i].setHighlighted(this.running && p.id === this.controlledId);
    });
    this.ball.updateVisuals();
  }

  private cameraUpdate(dt: number): void {
    const p = this.players[this.controlledId];
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    this.cameraRig.update(dt, 0, p, this.ball.position, aspect);
  }

  /** Resolução dinâmica: se o FPS cair muito, renderiza com menos pixels. */
  private trackPerformance(dt: number): void {
    const fps = 1 / Math.max(dt, 1e-3);
    this.fpsAvg += (fps - this.fpsAvg) * 0.05;
    if (this.fpsAvg < 27) this.lowFpsTime += dt;
    else this.lowFpsTime = Math.max(0, this.lowFpsTime - dt);
    if (this.lowFpsTime > 3 && this.pixelRatio > 0.75) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.engine.setHardwareScalingLevel(1 / this.pixelRatio);
      this.lowFpsTime = 0;
    }
  }

  get touchControls(): TouchInput | null {
    return this.touchInput;
  }
}
