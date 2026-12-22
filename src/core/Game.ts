import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Ball } from "../ball/Ball";
import { TeamAI } from "../ai/TeamAI";
import { CameraRig, type CameraMode } from "../camera/CameraRig";
import { COURT, teamSide, type TeamId } from "../config/court";
import { BLOCK, PHYSICS, PLAYER, TEMPO, type Difficulty, type Tempo } from "../config/gameplay";
import { Court } from "../court/Court";
import { InputManager } from "../input/InputManager";
import { KeyboardInput } from "../input/KeyboardInput";
import { TouchInput, isTouchDevice } from "../input/TouchInput";
import { FAULT_TEXT, MatchRules } from "../match/MatchRules";
import { CapsulePlayerView } from "../player/CapsulePlayerView";
import { GltfPlayerView } from "../player/GltfPlayerView";
import { emptyCommand, type PlayerCommand } from "../player/PlayerCommand";
import { faceTowards, setAnim, updatePlayer } from "../player/PlayerController";
import { createPlayerState, isBusy, isDown, type PlayerState } from "../player/PlayerState";
import type { PlayerView } from "../player/PlayerView";
import { ballInReach, bodyYAt, contactPreview, gradeTiming, KIND_HEIGHT, OMBRADA_H, PEITADA_H, peitoJump, planServe, planTouch, relaunchFrom, serveDepth, SERVE_POWER_SAFE, sharkSoon, sharkStance, sharkWindow, shotTarget, touchLead, type TimingGrade, type TouchResult } from "../player/Skills";
import { AimMarker, LandingMarker } from "../render/Markers";
import { positionAt, predictAtHeight, predictLanding, type Vec3Like } from "../ball/BallState";
import { Lighting, type TimeOfDay } from "../render/Lighting";
import { Arena } from "../court/Arena";
import { Footprints } from "../render/Footprints";
import type { ButtonPanel, InputSource, RawInput } from "../input/InputState";
import { forceGrade } from "../player/Force";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import { Hud } from "../ui/Hud";
import { canFullscreen } from "../ui/MobileFixes";
import { enterFullscreenLandscape } from "../ui/Overlays";
import { enableHavok } from "./Physics";
import type { QualityProfile } from "./Quality";
import { createRng } from "./Random";
import { UNIFORMS, uniformOf, type ControlMode, type UniformId } from "../config/settings";
import { TEAM_COLORS } from "../render/Markers";
import type { SoundSystem } from "../audio/Sound";


/** Tempo do início do chute do saque até o pé tocar a bola (casa com a animação "serve"). */
/**
 * Saque com corrida (Soccer Penalty Kick): o sacador fica ~2 m atrás da bola, um pouco à esquerda,
 * e dá dois passos até chutar. [tempo no clipe (s), à frente (m), à direita (m)] do quadril, medidos no arquivo.
 */
const SERVE_RUN: Array<[number, number, number]> = [[0.33, 0.67, 0.25], [0.5, 1.14, 0.39], [0.67, 1.72, 0.47], [0.83, 2.09, 0.55], [1.0, 2.48, 0.63], [1.17, 2.78, 0.68]];
const SERVE_FROM = 0.33, SERVE_CONTACT = 0.8, SERVE_SPEED = 1.1, SERVE_FOLLOW_END = 1.1;
const SERVE_SWING_TIME = (SERVE_CONTACT - SERVE_FROM) / SERVE_SPEED;
function serveRunAt(ct: number): [number, number] {
  const r = SERVE_RUN;
  if (ct <= r[0][0]) return [r[0][1], r[0][2]];
  for (let i = 0; i < r.length - 1; i++) {
    const [t0, f0, s0] = r[i], [t1, f1, s1] = r[i + 1];
    if (ct <= t1) { const u = (ct - t0) / (t1 - t0); return [f0 + (f1 - f0) * u, s0 + (s1 - s0) * u]; }
  }
  const l = r[r.length - 1];
  return [l[1], l[2]];
}
const [RUN_F0, RUN_R0] = serveRunAt(SERVE_FROM);
const [RUN_FC, RUN_RC] = serveRunAt(SERVE_CONTACT);
/** No contato o pé está 0,83 m à frente e 0,2 m à direita do quadril: daí a distância da bola no início da corrida. */
const SERVE_BACK = RUN_FC - RUN_F0 + 0.83;
const SERVE_LEFT = RUN_RC - RUN_R0 + 0.2;

export interface MatchOptions {
  target: 12 | 18;
  sets: 1 | 3;
  difficulty: Difficulty;
  /** Quem você controla: troca automática ou sempre o mesmo lado. */
  control: ControlMode;
  /** Alvo de onde a bola vai cair. */
  help: boolean;
  /** Só assistir: a CPU joga pelas duas duplas. */
  watch: boolean;
  /** Câmera do começo da partida (o botão 🎥 troca durante o jogo). */
  camera?: CameraMode;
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
  private landing!: LandingMarker;
  private arena!: Arena;
  private footprints!: Footprints;
  private aimAttack!: AimMarker;
  private aimPingo!: AimMarker;
  private userPaused = false;
  onPauseChange: (paused: boolean) => void = () => {};
  private running = false;
  private fpsAvg = 60;
  private lowFpsTime = 0;
  private pixelRatio = 1;
  onGameOver: (won: boolean, score: [number, number]) => void = () => {};
  onMenu: () => void = () => {};
  paused = () => false;
  /** Teste automático: a IA também joga pela sua dupla (?autoplay na URL). */
  private readonly urlAutoplay = new URLSearchParams(location.search).has("autoplay");
  /** A IA joga pela sua dupla (modo assistir, demonstração do menu ou ?autoplay). */
  autoplay = this.urlAutoplay;
  /** Partida de fundo do menu: sem placar, sem controles, recomeça sozinha. */
  private demo = false;
  private control: ControlMode = "auto";
  /** Sons (opcional: o jogo funciona mudo). */
  sound: SoundSystem | null = null;
  private lastBallV = { x: 0, y: 0 };
  private bounceCooldown = 0;
  private help = true;

  constructor(private canvas: HTMLCanvasElement, private uiRoot: HTMLElement, readonly quality: QualityProfile, readonly timeOfDay: TimeOfDay = "por_do_sol") {}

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


    await enableHavok(this.scene);

    this.lighting = new Lighting(this.scene, q, this.timeOfDay);
    this.scene.fogColor = this.lighting.fogColor;
    new Court(this.scene, q, this.lighting);
    this.arena = new Arena(this.scene, q, this.lighting);
    this.footprints = new Footprints(this.scene, q.level === "alta" ? 600 : q.level === "media" ? 400 : 200);
    this.ball = new Ball(this.scene, this.lighting);
    this.cameraRig = new CameraRig(this.scene);
    this.landing = new LandingMarker(this.scene);
    this.aimAttack = new AimMarker(this.scene);
    this.aimPingo = new AimMarker(this.scene);

    // Jogadores: 0 e 1 = sua dupla (laranja), 2 e 3 = CPU (azul)
    const defs: Array<[TeamId, 0 | 1, string, Color3]> = [
      [0, 0, "Você", new Color3(0.95, 0.5, 0.12)],
      [0, 1, "Parceiro", new Color3(0.95, 0.68, 0.2)],
      [1, 0, "CPU 1", new Color3(0.12, 0.38, 0.75)],
      [1, 1, "CPU 2", new Color3(0.2, 0.55, 0.85)],
    ];
    // Bonecos realistas (glTF com animações). Se o arquivo falhar, usa os bonecos simples.
    let container: Awaited<ReturnType<typeof GltfPlayerView.loadContainer>> | null = null;
    try {
      container = await GltfPlayerView.loadContainer(this.scene);
    } catch (err) {
      console.warn("Modelo do jogador não carregou; usando bonecos simples.", err);
    }
    defs.forEach(([team, slot, name, color], id) => {
      this.players.push(createPlayerState(id, team, slot, name));
      const shorts = team === 0 ? new Color3(0.12, 0.12, 0.14) : new Color3(0.95, 0.95, 0.95);
      this.views.push(container
        ? new GltfPlayerView(this.scene, this.lighting, container, color, shorts, name)
        : new CapsulePlayerView(this.scene, this.lighting, color, name));
      this.commands.set(id, emptyCommand());
    });

    // Entrada
    const sources: InputSource[] = [new KeyboardInput()];
    if (isTouchDevice()) {
      this.touchInput = new TouchInput(this.uiRoot);
      sources.push(this.touchInput);
    }
    this.input = new InputManager(sources);

    this.hud = new Hud(this.uiRoot, () => this.cameraRig.toggle(), () => this.setPaused(true),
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
    this.tempo = TEMPO[opts.difficulty];
    this.controlledId = 0;
    this.manualSwitchLock = false;
    this.userPaused = false;
    this.demo = false;
    this.autoplay = opts.watch || this.urlAutoplay;
    this.control = this.autoplay ? "auto" : opts.control;
    this.help = opts.help;
    // Lado direito (olhando para a rede) = z negativo = jogador 0; esquerdo = jogador 1.
    this.controlledId = this.control === "esquerda" ? 1 : 0;
    this.updateNames();
    this.rules.start(opts.target, 0, opts.sets);
    this.footprints.clear();
    this.cameraRig.setMode(opts.camera ?? "panoramica");
    this.setPlaying(true);
  }

  /** Partida CPU × CPU atrás do menu. */
  startDemo(): void {
    this.ais = [new TeamAI(0, "dificil", this.rng), new TeamAI(1, "dificil", this.rng)];
    this.demo = true;
    this.autoplay = true;
    this.control = "auto";
    this.help = true;
    this.userPaused = false;
    this.rules.start(18, this.rng() < 0.5 ? 0 : 1, 1);
    this.footprints.clear();
    this.cameraRig.mode = "panoramica";
    this.cameraRig.snap();
    this.running = true;
    this.hud.show(false);
    this.input.setEnabled(false);
    this.sound?.setQuiet(true);
    this.sound?.setAmbience(0.4);
  }

  /** Uniformes das duplas (camisa, short e cor no placar/alvos). */
  setUniforms(mine: UniformId, opp: UniformId): void {
    const ids = [mine, opp] as const;
    this.players.forEach((p, i) => {
      const u = uniformOf(ids[p.team]);
      this.views[i].setColors(Color3.FromHexString(u.shirt), Color3.FromHexString(u.shorts),
        { trim: u.trim ? Color3.FromHexString(u.trim) : undefined, kit: u.kit });
    });
    ids.forEach((id, t) => TEAM_COLORS[t].copyFrom(Color3.FromHexString(UNIFORMS[id].hud)));
    this.hud.setTeams(UNIFORMS[mine].hud, UNIFORMS[opp].hud);
    this.uniformLabels = [UNIFORMS[mine].label, UNIFORMS[opp].label];
  }
  private uniformLabels: [string, string] = ["Marinho e Ouro", "Vinho Raio"];

  /** Placar com "Você × CPU" ou, no modo assistir, com as cores das duplas. */
  private updateNames(): void {
    const [a, b] = this.uniformLabels;
    this.hud.setNames(...(this.autoplay ? [a === b ? `${a} 1` : a, a === b ? `${b} 2` : b] : ["Você", "CPU"]) as [string, string]);
  }

  /** Nomes no placar: "Você × CPU" ou as cores, no modo assistir. */
  get teamNames(): [string, string] {
    return this.hud.names;
  }

  setPaused(on: boolean): void {
    if (!this.running || this.userPaused === on) return;
    this.userPaused = on;
    this.input.setEnabled(!on);
    this.sound?.setAmbience(on ? 0 : 1);
    this.onPauseChange(on);
  }

  stop(): void {
    this.userPaused = false;
    this.running = false;
    this.rules.phase = "aguardando";
    this.setPlaying(false);
  }

  private setPlaying(on: boolean): void {
    this.running = on;
    this.demo = false;
    this.sound?.setQuiet(false);
    this.sound?.setAmbience(on ? 1 : 0);
    this.hud.show(on);
    this.input.setEnabled(on);
  }

  private bindRuleEvents(): void {
    const ev = this.rules.events;
    ev.on("serveReady", () => { this.placeForServe(); this.sound?.whistle("curto"); });
    ev.on("point", ({ winner, reason }) => {
      if (reason === "dentro" || reason === "fora" || reason === "lado_proprio") this.sound?.sand(1);
      // apito logo depois da bola cair; a torcida vibra mais com os pontos da sua dupla
      window.setTimeout(() => this.sound?.whistle("curto"), 180);
      this.sound?.cheer(this.autoplay ? 0.5 : winner === 0 ? 0.85 : 0.3);
      const b = this.ball.position;
      if (b.y < 0.3) this.footprints.ballMark(b.x, b.z);
      this.arena.cheer();
      const who = this.autoplay ? `Ponto: ${this.hud.names[winner]}` : winner === 0 ? "Ponto seu!" : "Ponto da CPU";
      this.hud.toast(`${FAULT_TEXT[reason]}<br><small>${who}</small>`, 2);
      // (quem está no salto do shark ou caído na areia termina o movimento antes)
      for (const p of this.players) if (p.team === winner && !isBusy(p)) setAnim(p, "celebrate");
    });
    ev.on("touch", () => { this.manualSwitchLock = false; });
    ev.on("setOver", ({ winner, sets }) => {
      window.setTimeout(() => this.sound?.whistle("longo"), 500);
      const who = this.autoplay ? this.hud.names[winner] : winner === 0 ? "sua dupla" : "CPU";
      this.hud.toast(`Set para ${who}!<br><small>Sets ${sets[0]} × ${sets[1]}</small>`, 3);
    });
    ev.on("gameOver", ({ winner, score }) => {
      if (this.demo) { this.startDemo(); return; }
      this.sound?.whistle("duplo");
      this.sound?.cheer(1);
      this.sound?.jingle(this.autoplay || winner === 0);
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
      p.pendingAction = null; p.pendingKind = null; p.pendingPower = null; p.locked = false;
      setAnim(p, "idle");
      if (p.team === team && p.slot === slot) {
        p.x = spot.x; p.z = spot.z; p.locked = true;
      } else if (p.team === team) {
        p.x = side * 2.5; p.z = -spot.z;
      } else {
        p.x = side * 5.5; p.z = p.slot === 0 ? -2.2 : 2.2;
      }
      faceTowards(p, 0, p.z, true);
    }
    const server = this.players.find((p) => p.team === team && p.slot === slot)!;
    if (team === 0 && this.control === "auto") this.controlledId = server.id;
    this.serveRun = null;
    this.serveSwing = null;
    this.placeServer(server);
  }

  private update(dt: number): void {
    const raw = this.input.poll();
    if (raw.pause && this.running && !this.demo) this.setPaused(!this.userPaused);
    if (!this.running || this.paused() || this.userPaused) {
      this.syncViews(dt);
      this.cameraUpdate(dt);
      return;
    }

    if (raw.toggleCamera) this.cameraRig.toggle();
    if (raw.switchPlayer && this.rules.phase !== "saque" && this.control === "auto") {
      this.controlledId = this.controlledId === 0 ? 1 : 0;
      this.manualSwitchLock = true;
    }
    this.autoSwitch();
    // O toque armado pela barra vai junto com o controle: o jogador que você deixou não fica com ele.
    if (this.controlledId !== this.lastControlled) {
      const prev = this.players[this.lastControlled];
      if (prev && prev.pendingPower !== null) { prev.pendingAction = null; prev.pendingKind = null; prev.pendingPower = null; }
      this.lastControlled = this.controlledId;
    }

    // Botões da fase da jogada (recepção/levantada, ataque ou saque) e barra de força.
    this.updatePanel();
    this.filterCharge(raw);

    // Comando do jogador humano
    const human = this.commands.get(this.controlledId)!;
    const fwd = this.cameraRig.groundForward();
    InputManager.toCommand(raw, fwd.x, fwd.z, human);

    // IA (inclui o seu parceiro)
    const ball = this.ball.position, bv = this.ball.velocity;
    for (const ai of this.ais) {
      ai.update(dt, this.players, ai.team === 0 && !this.autoplay ? this.controlledId : null, ball, bv, this.rules, this.players, this.commands);
    }

    // Bola em jogo (ou esperando o saque adversário): base de espera.
    const ph = this.rules.phase, st = this.rules.servingTeam;
    for (const p of this.players) p.ready = ph === "jogo" || (ph === "saque" && !(p.team === st && p.slot === this.rules.server[st]));
    for (const p of this.players) updatePlayer(p, this.commands.get(p.id)!, dt, 1, this.ball.position);
    this.updateServeRun(dt);

    if (this.rules.phase !== "saque" && this.serveMeter !== null) { this.serveMeter = null; this.hud.servePower(null); }
    if (this.rules.phase === "saque") { this.handleServe(human); this.updateServeSwing(dt); }
    else if (this.rules.phase === "jogo") { this.updateTouchSwing(dt); this.handleBlock(); this.handleContacts(human); }
    else if (this.touchSwing) this.updateTouchSwing(dt);

    this.ballSounds(dt);
    this.rules.update(dt, this.ball.position, this.ball.velocity.y);
    const bp = this.ball.position;
    this.prevBall.x = bp.x; this.prevBall.y = bp.y; this.prevBall.z = bp.z;
    this.updateMarkers(dt, human);

    this.syncViews(dt);
    this.cameraUpdate(dt);
    this.updateForceMeter(raw);
    this.trackPerformance(dt);
    this.hud.update(this.rules.snapshot(), dt, this.fpsAvg, this.quality.level);
  }

  /** Ritmo da partida (altura das bolas), pela dificuldade escolhida. */
  private tempo: Tempo = TEMPO.normal;

  /** Tempo desde que a barra de força do saque foi ligada (null = desligada). */
  private serveMeter: number | null = null;

  /** Força atual da barra: sobe e desce (0 → 1 → 0) em 1,7 s. */
  private get servePower(): number {
    const t = ((this.serveMeter ?? 0) / 1.7) % 1;
    return t < 0.5 ? t * 2 : 2 - t * 2;
  }

  private handleServe(human: PlayerCommand): void {
    const team = this.rules.servingTeam;
    const server = this.players.find((p) => p.team === team && p.slot === this.rules.server[team])!;
    const side = teamSide(team);
    if (!this.serveRun) this.placeServer(server);
    const isHuman = server.id === this.controlledId && team === 0 && !this.autoplay;
    // Barra de força: 1º toque liga a barra (ela vai e volta), 2º toque trava a força e saca.
    if (isHuman && this.serveMeter !== null) {
      this.serveMeter += this.engine.getDeltaTime() / 1000;
      this.hud.servePower(this.servePower);
    }
    if (!server.pendingAction) return;

    server.pendingAction = null;
    if (isHuman && this.serveMeter === null) {
      this.serveMeter = 0;
      this.hud.servePower(0);
      return;
    }
    if (this.serveSwing) return;
    // Força e mira ficam travadas agora; a bola só sai quando o pé chega nela (balanço da perna).
    const power = isHuman ? this.servePower : undefined;
    this.serveMeter = null;
    this.hud.servePower(null);
    const aimZ = isHuman ? human.moveZ : this.ais[team].decisions.get(server.id)?.aimZ ?? 0;
    this.serveSwing = { t: SERVE_SWING_TIME, power, aimZ, isHuman };
    // Corrida: de frente para a rede, à frente = (−lado, 0) e à direita = (0, lado).
    this.serveRun = { p: server, x0: server.x, z0: server.z, fx: -side, rz: side, e: 0 };
    setAnim(server, "serve", SERVE_SWING_TIME);
  }

  /** Bola parada na areia, no ponto do saque; o sacador fica atrás dela (um pouco à esquerda) para a corrida. */
  private serveBall = { x: 0, z: 0 };

  private placeServer(server: PlayerState): void {
    const side = teamSide(server.team);
    const spot = this.rules.serverSpot(server.team);
    this.serveBall = { x: spot.x - side * 0.35, z: server.z + side * SERVE_LEFT };
    server.x = this.serveBall.x + side * SERVE_BACK;
    server.facing = server.targetFacing = -side * Math.PI / 2;
    this.ball.hold({ x: this.serveBall.x, y: 0.11, z: this.serveBall.z });
  }

  /** Corrida do saque em andamento: o corpo anda junto com os passos da animação (e segue um pouco depois do chute). */
  private serveRun: { p: PlayerState; x0: number; z0: number; fx: number; rz: number; e: number } | null = null;

  private updateServeRun(dt: number): void {
    const r = this.serveRun;
    if (!r) return;
    r.e += dt;
    const ct = Math.min(SERVE_FOLLOW_END, SERVE_FROM + r.e * SERVE_SPEED);
    const [f, s] = serveRunAt(ct);
    r.p.x = r.x0 + r.fx * (f - RUN_F0);
    r.p.z = r.z0 + r.rz * (s - RUN_R0);
    r.p.vx = r.p.vz = 0;
    if (ct >= SERVE_FOLLOW_END) {
      this.serveRun = null;
      if (this.rules.phase !== "saque") r.p.locked = false;
    }
  }

  /** Chute do saque em andamento: espera o pé chegar na bola. */
  private serveSwing: { t: number; power: number | undefined; aimZ: number; isHuman: boolean } | null = null;

  private updateServeSwing(dt: number): void {
    const sw = this.serveSwing;
    if (!sw) return;
    if (this.rules.phase !== "saque") { this.serveSwing = null; return; }
    sw.t -= dt;
    if (sw.t > 0) return;
    this.serveSwing = null;
    const team = this.rules.servingTeam;
    const server = this.players.find((p) => p.team === team && p.slot === this.rules.server[team])!;
    const err = sw.isHuman ? 0.8 : this.ais[team].errorScale;
    const from = { x: this.serveBall.x, y: 0.25, z: this.serveBall.z };
    const res = planServe(team, from, sw.aimZ, err, this.rng, sw.power, this.tempo);
    this.ball.launch(from, res.velocity, res.spin);
    this.fromServe = true;
    this.sound?.contact("pe", Math.hypot(res.velocity.x, res.velocity.y, res.velocity.z));
    // (o sacador continua preso só até o fim da passada; quem solta é a corrida)
    if (!this.serveRun) server.locked = false;
    server.cooldown = PLAYER.actionCooldown;
    this.rules.onServe(server.id, from.x);
  }

  /**
   * Toque em andamento: o golpe já foi decidido e a animação começou no preparo. A bola segue
   * a trajetória dela e é conduzida até a parte do corpo; sai só no contato.
   */
  private touchSwing: {
    p: PlayerState; res: TouchResult; lead: number; t: number; from: Vec3Like; vel: Vec3Like;
    /** Ponto previsto do contato (de onde a velocidade de saída foi calculada). */
    planned: Vec3Like;
    /** Onde o jogador precisa estar no contato (a parte do corpo fica na bola). */
    stepTo: { x: number; z: number };
    after: () => void;
    /** Momento (s) do som do golpe, quando ele não toca logo no início (shark). */
    cue?: number;
  } | null = null;

  private updateTouchSwing(dt: number): void {
    const sw = this.touchSwing;
    if (!sw) return;
    sw.t += dt;
    if (sw.cue !== undefined && sw.t >= sw.cue) { this.sound?.swoosh(); sw.cue = undefined; }
    const nat = positionAt(sw.from, sw.vel, Math.min(sw.t, sw.lead));
    const cp = this.views[sw.p.id].contactPoint(sw.res.part);
    // O corpo dá um passo curto até a posição do contato (até ~4 m/s): quem encontra a bola é o jogador.
    if (sw.t < sw.lead) {
      const ox = sw.stepTo.x - sw.p.x, oz = sw.stepTo.z - sw.p.z, d = Math.hypot(ox, oz);
      const left = Math.max(dt, sw.lead - sw.t + dt);
      const step = Math.min(d, Math.max(d * dt / left, 0), 4 * dt);
      if (d > 1e-4) { sw.p.x += (ox / d) * step; sw.p.z += (oz / d) * step; }
    }
    // O "ímã" até a parte do corpo é limitado (35 cm): o resto da diferença é o passo do jogador.
    const mx = cp.x - nat.x, my = cp.y - nat.y, mz = cp.z - nat.z, md = Math.hypot(mx, my, mz);
    if (md > 0.35) { const k = 0.35 / md; cp.x = nat.x + mx * k; cp.y = nat.y + my * k; cp.z = nat.z + mz * k; }
    const u = Math.min(1, sw.t / Math.max(0.01, sw.lead)), w = u * u * (3 - 2 * u);
    const pos = { x: nat.x + (cp.x - nat.x) * w, y: Math.max(0.12, nat.y + (cp.y - nat.y) * w), z: nat.z + (cp.z - nat.z) * w };
    if (sw.t < sw.lead && this.rules.phase === "jogo") { this.ball.hold(pos); return; }
    this.touchSwing = null;
    if (sw.p.locked && !(this.rules.phase === "saque")) sw.p.locked = false;
    this.ball.launch(pos, relaunchFrom(sw.planned, sw.res.velocity, pos), sw.res.spin);
    sw.after();
  }

  /** Bola do quadro anterior: o bloqueio varre o caminho entre os dois quadros (bolas de ataque são rápidas). */
  private prevBall = { x: 0, y: 0, z: 0 };
  /** A bola em jogo saiu do saque (saque não pode ser bloqueado). */
  private fromServe = false;

  /**
   * Bloqueio: um defensor no ar, colado na rede, com a bola do adversário passando pelo corpo
   * (do quadril à cabeça, acima da altura da rede). Conta como toque da dupla que bloqueou.
   */
  private handleBlock(): void {
    const last = this.rules.touchTeam;
    if (this.touchSwing || this.fromServe || last === null) return;
    const a = this.prevBall, b = this.ball.position, v = this.ball.velocity;
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 3) return; // bola "teletransportada" (saque, reposição)
    for (const p of this.players) {
      if (p.team === last || p.onGround || isDown(p) || Math.abs(p.x) > 1.5) continue;
      const side = teamSide(p.team);
      if (v.x * side <= 0) continue; // a bola precisa estar vindo para o lado dele
      for (let i = 1; i <= 6; i++) {
        const u = i / 6;
        const x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u, z = a.z + (b.z - a.z) * u;
        const rel = y - p.y;
        if (Math.abs(x - p.x) < BLOCK.zoneX && Math.abs(z - p.z) < BLOCK.zoneZ && rel > BLOCK.minRel && rel < BLOCK.maxRel
          && y > COURT.netHeight - 0.15) {
          this.block(p, { x, y, z }, v, rel);
          return;
        }
      }
    }
  }

  private block(p: PlayerState, at: Vec3Like, v: Vec3Like, rel: number): void {
    const side = teamSide(p.team);
    const legal = this.rules.onTouch(p.id, p.team);
    this.fromServe = false;
    const r = () => this.rng();
    const speed = Math.hypot(v.x, v.z);
    // Bloqueio "seco" volta para o lado do atacante; o amortecido sobe no lado de quem bloqueou (o parceiro joga).
    const stuff = r() < BLOCK.stuff;
    const nv = stuff
      ? { x: -side * (1.2 + speed * 0.15 + r()), y: 0.6 + r() * 1.6, z: v.z * 0.2 + (r() * 2 - 1) * 1.2 }
      : { x: side * (1.6 + r() * 1.6), y: 4.4 + r() * 1.2, z: (r() * 2 - 1) * 1.0 };
    const head = rel > 1.45;
    if (head) setAnim(p, "touch_cabeca");
    this.ball.launch(at, nv, 0);
    this.sound?.contact(head ? "cabeca" : "peito", speed);
    if (!legal) return;
    this.hud.shot(stuff ? "Bloqueio!" : "Bloqueio amortecido", p.team, stuff);
    if (stuff) this.sound?.ooh();
  }

  private handleContacts(human: PlayerCommand): void {
    if (this.touchSwing) return;
    const now = this.ball.position, bv0 = this.ball.velocity;
    const bv = { x: bv0.x, y: bv0.y, z: bv0.z };
    // Decide pelo ponto onde a bola vai estar no contato (o golpe começa antes dela chegar).
    const ball = contactPreview(now, bv);
    const leadNow = touchLead(now, bv);
    // Compara com o corpo no mesmo instante (no ar, o jogador sobe/cai durante o preparo).
    const at = (p: PlayerState) => ({ ...p, y: bodyYAt(p, leadNow) });
    // Mede há quanto tempo a bola está ao alcance de cada jogador sem ação (para o "atrasado").
    for (const p of this.players) {
      const inReach = ballInReach(at(p), ball) !== null;
      if (!inReach) p.reachTime = 0;
      else if (!p.pendingAction) p.reachTime += this.engine.getDeltaTime() / 1000;
    }
    for (const p of this.players) {
      if (!p.pendingAction || p.cooldown > 0 || isBusy(p)) continue;
      // Toque/golpe escolhido nos botões (null = automático, pela altura da bola) e força da barra.
      const kind = p.pendingAction === "pingo" ? null : p.pendingKind;
      const power = p.pendingAction === "pingo" ? null : p.pendingPower;
      const isAttack = p.pendingAction === "attack";
      // O botão fica valendo enquanto espera a hora do golpe (sem contar como "cedo").
      const hold = () => { p.pendingTime = Math.max(p.pendingTime, 0.05); p.pressAge = 0; };
      const canShark = p.pendingAction === "attack" && (kind === null || kind === "shark");
      // Shark: ataque com a bola alta perto da rede. O salto mortal começa agora, no chão (~0,6 s antes
      // do contato), então ele é decidido pela bola mais adiante, não pelo alcance de agora.
      const shark = canShark ? sharkWindow(p, now, bv) : null;
      const isHumanP = p.id === this.controlledId && p.team === 0 && !this.autoplay;
      // ATAQUE do humano apertado antes da hora com a levantada alta perto da rede: fica valendo
      // até a janela do shark abrir.
      if (!shark && isHumanP && canShark && sharkSoon(p, now, bv)) { hold(); continue; }
      // Ataque de PEITO ou OMBRO no chão: pula sozinho na hora certa (o golpe sai no ar, na rede).
      if (isAttack && (kind === "peito" || kind === "ombro") && p.onGround) {
        const j = peitoJump(p, now, bv, kind === "ombro" ? OMBRADA_H : PEITADA_H);
        if (j?.now) {
          // o ataque fica valendo até o peito chegar na bola (perto do alto do pulo), e o corpo já sobe
          // na pose da peitada (braços abertos, longe da bola)
          p.vy = PLAYER.jumpVelocity; p.onGround = false;
          p.pendingTime = Math.max(p.pendingTime, PLAYER.jumpVelocity / PHYSICS.gravity + 0.3); p.pressAge = 0;
          setAnim(p, kind === "ombro" ? "ombrada" : "peitada", j.t);
          continue;
        }
        if (j) { hold(); continue; }
      }
      const rel = shark ? shark.at.y : ballInReach(at(p), ball);
      if (rel === null) continue;
      // CHAPA, PEITO e OMBRO esperam a bola descer até o pé / o peito / o ombro (no ar, perto do alto do pulo).
      if (!shark && bv.y < 0 && ((kind === "chapa" && p.onGround && rel > KIND_HEIGHT.chapaMax)
        || (kind === "peito" && rel > (p.onGround ? KIND_HEIGHT.peitoGroundMax : KIND_HEIGHT.peitoAirMax))
        || (kind === "ombro" && rel > (p.onGround ? KIND_HEIGHT.ombroGroundMax : KIND_HEIGHT.ombroAirMax)))) { hold(); continue; }
      const hitBall = shark ? shark.at : ball;

      const action = p.pendingAction;
      p.pendingAction = null; p.pendingKind = null; p.pendingPower = null;
      p.cooldown = PLAYER.actionCooldown;
      const before = this.rules.touchesBefore(p.team);
      const legal = this.rules.onTouch(p.id, p.team);
      this.fromServe = false;
      const partner = this.players.find((o) => o.team === p.team && o.id !== p.id)!;
      const isHuman = isHumanP;
      const decision = this.ais[p.team].decisions.get(p.id);
      // Mira do humano: a direção do joystick no momento do toque (em coordenadas do mundo).
      const aim = isHuman ? this.humanAim(human, p.team) : { z: decision?.aimZ ?? 0, depth: decision?.aimDepth ?? 0.6 };
      // Timing: o humano é avaliado pelo momento do botão; a IA, por sorte + dificuldade.
      let timing: { grade: TimingGrade; quality: number };
      if (isHuman) {
        // PEITO/OMBRO no ar: o botão foi apertado antes do pulo (que o jogo fez na hora certa)
        if ((kind === "peito" || kind === "ombro") && !p.onGround) p.pressAge = Math.min(p.pressAge, 0.1);
        const lateTime = shark ? 0 : p.reachTime;
        // Com a barra, a nota é a força (o toque espera a bola); apertado com a bola já passando = atrasado.
        timing = power !== null && lateTime <= 0.12 ? forceGrade(power)
          : gradeTiming(p.pressAge, lateTime, Math.hypot(hitBall.x - p.x, hitBall.z - p.z) * (shark ? 0.6 : 1));
        // Toque saiu com o botão ainda apertado: esse aperto acabou (a barra trava aqui).
        if (this.heldCharge) { this.usedCharge = this.heldCharge.id; this.hud.force(power ?? this.heldCharge.power, true); this.heldCharge = null; }
      } else {
        const q = Math.max(0.2, Math.min(1, 1 - this.rng() * 0.45 * this.ais[p.team].errorScale));
        timing = { grade: q >= 0.82 ? "perfeito" : "bom", quality: q };
      }
      p.reachTime = 0;
      const res = planTouch(p, hitBall, action, {
        teamTouches: before,
        partner,
        aimZ: aim.z,
        aimDepth: aim.depth,
        quality: timing.quality,
        errorScale: isHuman ? 0.85 : this.ais[p.team].errorScale,
        rng: this.rng,
        tempo: this.tempo,
        shark: !!shark,
        kind: kind === "shark" ? null : kind,
        power,
      });
      // O golpe começa agora (preparo) e a bola sai no contato, conduzida até a parte do corpo.
      let lead = shark ? shark.lead : leadNow;
      let contactY = rel;
      let stepTo: { x: number; z: number };
      let cue: number | undefined;
      if (res.anim === "shark") {
        lead = Math.max(lead, 0.05);
        // de lado para a rede, com o pé do contato embaixo da bola; o corpo vira durante o último passo
        const st = sharkStance(hitBall, res.target, lead, p.team);
        stepTo = { x: st.x, z: st.z };
        p.targetFacing = st.facing;
        p.fall = this.rng() < 0.5 ? "side" : "front";
        cue = Math.max(0, lead - 0.22);
      } else {
        // Distância da bola ao corpo no contato de cada golpe (o pé da chapa encontra a bola ~0,9 m à frente).
        const reachAhead = { touch_pe: 0.9, kick: 0.9, touch_coxa: 0.33, touch_peito: 0.27, touch_ombro: 0.25, peitada: 0.26, ombrada: 0.25, touch_cabeca: 0.22 }[res.anim as string] ?? 0.3;
        let dx = ball.x - p.x, dz = ball.z - p.z;
        const dl = Math.hypot(dx, dz);
        if (dl < 1e-3) { dx = Math.sin(p.facing); dz = Math.cos(p.facing); } else { dx /= dl; dz /= dl; }
        stepTo = { x: ball.x - dx * reachAhead, z: ball.z - dz * reachAhead };
        faceTowards(p, ball.x, ball.z, true);
      }
      setAnim(p, res.anim, lead, contactY);
      const after = () => {
        this.sound?.contact(res.part, Math.hypot(res.velocity.x, res.velocity.y, res.velocity.z));
        if (!legal) return;
        const big = res.fundamental === "ataque" || res.fundamental === "pingo";
        this.hud.shot(res.name, p.team, big);
        if (res.anim === "shark") this.sound?.ooh();
        else if (res.fundamental === "ataque" && Math.hypot(res.velocity.x, res.velocity.z) > 13) this.sound?.ooh();
        if (isHuman) this.hud.grade(timing.grade);
      };
      // Durante o preparo o corpo para de correr (no chão) e só dá o passo do golpe.
      if (p.onGround) { p.vx = 0; p.vz = 0; }
      p.locked = true;
      this.touchSwing = { p, res, lead, t: 0, from: { x: now.x, y: now.y, z: now.z }, vel: bv, planned: { x: hitBall.x, y: hitBall.y, z: hitBall.z }, stepTo, after, cue };
      if (lead <= 0) this.updateTouchSwing(0);
      else this.ball.hold(now);
      break; // um toque por quadro
    }
  }

  /** Bola batendo na rede ou quicando na areia depois do ponto. */
  private ballSounds(dt: number): void {
    const b = this.ball.position, v = this.ball.velocity, last = this.lastBallV;
    this.bounceCooldown -= dt;
    if (!this.ball.isHeld && this.bounceCooldown <= 0) {
      const nearNet = Math.abs(b.x) < 0.6 && b.y < COURT.netHeight + 0.15 && Math.abs(b.z) < COURT.halfWidth + 0.3;
      if (nearNet && Math.abs(last.x) > 1.5 && (Math.sign(v.x) !== Math.sign(last.x) || Math.abs(v.x) < Math.abs(last.x) * 0.5)) {
        this.sound?.net(); this.bounceCooldown = 0.25;
      } else if (this.rules.phase !== "jogo" && b.y < 0.35 && last.y < -1.2 && v.y > 0) {
        this.sound?.sand(Math.min(1, -last.y / 6)); this.bounceCooldown = 0.12;
      }
    }
    last.x = v.x; last.y = v.y;
  }

  /** Mira do humano a partir do joystick: lados = Z do mundo; em direção à rede adversária = profundidade. */
  private humanAim(cmd: PlayerCommand, team: TeamId): { z: number; depth: number } {
    const toward = cmd.moveX * -teamSide(team);
    return { z: cmd.moveZ, depth: Math.max(0, Math.min(1, 0.6 + toward * 0.45)) };
  }

  /** Alvo de queda da bola e mira do jogador. */
  private updateMarkers(dt: number, human: PlayerCommand): void {
    const phase = this.rules.phase;
    const bp = this.ball.position, bv = this.ball.velocity;
    const land = phase === "jogo" && !this.ball.isHeld ? predictLanding(bp, bv) : null;
    if (land && land.t > 0.05 && this.help) this.landing.show(land.x, land.z, land.t, dt);
    else this.landing.hide();

    // Mira aparece quando é a vez da sua dupla atacar (2º/3º toque) ou no seu saque.
    const me = this.players[this.controlledId];
    const aim = this.humanAim(human, 0);
    const mySaque = phase === "saque" && this.rules.servingTeam === 0 && me.locked;
    const myAttack = phase === "jogo" && this.rules.touchTeam === 0 && this.rules.touches >= 1 &&
      this.rules.canTouch(me.id, 0) && (land === null || land.x < 0);
    if (!this.autoplay && (mySaque || myAttack)) {
      const sx = serveDepth(this.serveMeter === null ? SERVE_POWER_SAFE : this.servePower);
      const a = mySaque ? { x: sx, y: 0, z: Math.max(-4.2, Math.min(4.2, aim.z * 3.4)) } : shotTarget(0, "attack", aim.z, aim.depth);
      this.aimAttack.show(a.x, a.z, "attack", dt);
      if (myAttack) {
        const pg = shotTarget(0, "pingo", aim.z, aim.depth);
        this.aimPingo.show(pg.x, pg.z, "pingo", dt);
      } else this.aimPingo.hide();
    } else {
      this.aimAttack.hide();
      this.aimPingo.hide();
    }
  }

  /** Botões que aparecem agora. */
  private panel: ButtonPanel = "toque";
  /** Jogador controlado no quadro anterior. */
  private lastControlled = 0;
  /** Aperto do botão de toque/golpe que já virou toque (segurado até a bola chegar): não vale de novo. */
  private usedCharge: number | null = null;
  /** Aperto sendo segurado neste quadro (id), para marcar como usado se o toque sair. */
  private heldCharge: { id: number; power: number } | null = null;

  /**
   * Recepção e levantada: OMBRO, CABEÇA, CHAPA e PEITO. Depois de dois toques da sua dupla: ATAQUE
   * (OMBRO, CABEÇA e SHARK). No seu saque: só SACAR.
   */
  private updatePanel(): void {
    const r = this.rules;
    const ourServe = r.phase === "saque" && r.servingTeam === 0;
    const next: ButtonPanel = ourServe ? "saque"
      : r.phase === "jogo" && r.touchTeam === 0 && r.touches === 2 ? "ataque" : "toque";
    if (next === this.panel) return;
    this.panel = next;
    this.input.setPanel(next);
  }

  /** O aperto que já virou toque não arma outro (nem no parceiro, quando o controle troca). */
  private filterCharge(raw: RawInput): void {
    if (this.usedCharge !== null) {
      if (raw.charge?.id === this.usedCharge) raw.charge = null;
      if (raw.pick?.id === this.usedCharge) raw.pick = null;
    }
    this.heldCharge = raw.charge ? { id: raw.charge.id, power: raw.charge.power } : null;
  }

  /** Barra de força ao lado do jogador controlado: sobe com o botão apertado e mostra onde travou. */
  private updateForceMeter(raw: RawInput): void {
    const shown = this.heldCharge ?? (raw.pick ? { id: raw.pick.id, power: raw.pick.power } : null);
    if (!shown) { this.hud.force(null); return; }
    const p = this.players[this.controlledId];
    const canvas = this.engine.getRenderingCanvas();
    const rect = canvas?.getBoundingClientRect();
    let sx = 0.6, sy = 0.5;
    if (rect && this.scene.activeCamera) {
      const v = Vector3.Project(new Vector3(p.x, p.y, p.z), Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), new Viewport(0, 0, 1, 1));
      if (v.z > 0 && v.z < 1) { sx = v.x; sy = v.y; }
    }
    this.hud.force(shown.power, !this.heldCharge, rect ? rect.left + sx * rect.width : 0, rect ? rect.top + sy * rect.height : 0);
  }

  /** Controle troca para o jogador da sua dupla mais perto de onde a bola vai chegar. */
  private autoSwitch(): void {
    if (this.rules.phase !== "jogo" || this.manualSwitchLock || this.control !== "auto") return;
    const mine = this.players.filter((p) => p.team === 0);
    const current = mine.find((p) => p.id === this.controlledId)!;
    const other = mine.find((p) => p.id !== this.controlledId)!;
    // Quem acabou de tocar não pode tocar de novo: passa o controle para o outro.
    if (this.rules.touchTeam === 0 && this.rules.lastToucher === current.id && this.rules.touches < 3) {
      this.controlledId = other.id;
      return;
    }
    // Caído na areia (depois do shark): o parceiro assume.
    if (isDown(current) && !isDown(other)) { this.controlledId = other.id; return; }
    const pred = predictAtHeight(this.ball.position, this.ball.velocity, 1.0);
    if (!pred || pred.x > 0 || pred.x < -(COURT.halfLength + 3)) return;
    if (!this.rules.canTouch(other.id, 0)) return;
    const dCur = Math.hypot(current.x - pred.x, current.z - pred.z);
    const dOther = Math.hypot(other.x - pred.x, other.z - pred.z);
    if (dOther + 0.8 < dCur) this.controlledId = other.id;
  }

  private syncViews(dt: number): void {
    this.arena.update(dt);
    for (const p of this.players) this.footprints.track(p.id, p.x, p.z, p.facing, p.onGround, Math.hypot(p.vx, p.vz));
    this.footprints.flush();
    const b = this.ball.position;
    this.players.forEach((p, i) => {
      this.views[i].sync(p, dt);
      this.views[i].lookAt(p.anim === "celebrate" ? null : b);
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
