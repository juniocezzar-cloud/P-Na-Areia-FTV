import { COURT, teamSide } from "../config/court";
import { PHYSICS, PLAYER } from "../config/gameplay";
import type { PlayerCommand } from "./PlayerCommand";
import { isBusy, isDown, type PlayerAnim, type PlayerState } from "./PlayerState";
import { sharkFallAt } from "./SharkTiming";

/**
 * Movimento do jogador (cinemático, sem Havok): corrida, pulo e limites de quadra.
 * Lógica pura: recebe estado + comando e atualiza o estado.
 */
/** Velocidade máxima de giro do corpo (rad/s): vira rápido, mas não "teleporta". */
const TURN_RATE = 11;
/** Giro parado com passinhos (animação de giro): mais lento, para os pés acompanharem. */
const TURN_STEP_RATE = 6.5;
/** A partir deste ângulo (rad) o giro parado vira um giro com passos. */
const TURN_STEP_MIN = 0.8;
/**
 * Shark: depois do contato o corpo continua o salto mortal e cai na areia (nunca em pé):
 * meio de lado (deita, senta e levanta) ou de quatro apoios (mãos na areia e levanta).
 * Durações iguais aos trechos das animações em GltfPlayerView.
 */
const FALL_SIDE_TIME = 0.8;
const FALL_FRONT_TIME = 1.2;
const GETUP_TIME = 1.15;
/** Toque escolhido com a barra: quanto tempo (s) ele espera a bola depois de soltar o botão. */
const ARMED_TIME = 1.1;

/**
 * @param look ponto que o jogador acompanha quando está parado (a bola).
 */
export function updatePlayer(s: PlayerState, cmd: PlayerCommand, dt: number, speedFactor = 1, look: { x: number; z: number } | null = null): void {
  // Ações: guardam a intenção por um tempo curto (buffer), facilitando o tempo do toque.
  if (s.cooldown > 0) s.cooldown -= dt;
  if (s.pendingAction) {
    s.pendingTime -= dt;
    s.pressAge += dt;
    if (s.pendingTime <= 0) { s.pendingAction = null; s.pendingKind = null; s.pendingPower = null; }
  }
  const pressed = cmd.attack ? "attack" : cmd.pingo ? "pingo" : cmd.touch ? "touch" : null;
  if (pressed) {
    s.pendingAction = pressed; s.pressAge = 0;
    s.pendingKind = pressed === "pingo" ? null : cmd.kind ?? null;
    s.pendingPower = pressed === "pingo" ? null : cmd.power ?? null;
    // Toque escolhido com a barra de força: fica armado até a bola chegar (a força já está travada).
    s.pendingTime = s.pendingPower !== null ? ARMED_TIME : PLAYER.actionBuffer;
  } else if (cmd.charging) {
    // Botão ainda apertado: a ação fica armada com a força do momento (sai sozinha se a bola chegar).
    const c = cmd.charging;
    s.pendingAction = c.action; s.pendingKind = c.kind; s.pendingPower = c.power;
    s.pendingTime = Math.max(s.pendingTime, ARMED_TIME); s.pressAge = 0;
  }

  // Movimento horizontal com aceleração
  let mx = cmd.moveX, mz = cmd.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (s.locked || isBusy(s)) { mx = 0; mz = 0; }
  const control = s.onGround ? 1 : 0.35;
  const maxSpeed = PLAYER.runSpeed * speedFactor;
  const tx = mx * maxSpeed, tz = mz * maxSpeed;
  const k = Math.min(1, PLAYER.acceleration * control * dt / maxSpeed);
  s.vx += (tx - s.vx) * k;
  s.vz += (tz - s.vz) * k;

  // Pulo
  if (cmd.jump && s.onGround && !s.locked && !isBusy(s)) {
    s.vy = PLAYER.jumpVelocity;
    s.onGround = false;
  }
  if (!s.onGround) s.vy -= PHYSICS.gravity * dt;

  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;
  if (s.y <= 0) { s.y = 0; s.vy = 0; s.onGround = true; }

  // Limites: não passa da rede e não vai longe demais da quadra
  const side = teamSide(s.team);
  const minX = side < 0 ? -(COURT.halfLength + PLAYER.outsideMargin) : PLAYER.netClearance;
  const maxX = side < 0 ? -PLAYER.netClearance : COURT.halfLength + PLAYER.outsideMargin;
  if (s.x < minX) { s.x = minX; s.vx = 0; }
  if (s.x > maxX) { s.x = maxX; s.vx = 0; }
  const maxZ = COURT.halfWidth + PLAYER.outsideMargin;
  if (Math.abs(s.z) > maxZ) { s.z = Math.sign(s.z) * maxZ; s.vz = 0; }

  // Direção do corpo: no futevôlei o jogador recua de costas, olhando para a rede.
  const speed = Math.hypot(s.vx, s.vz);
  const towardNet = -side; // +1: rede em +x
  const netFacing = towardNet > 0 ? Math.PI / 2 : -Math.PI / 2;
  const backing = speed > 0.6 && s.vx * towardNet < -0.55 * speed;
  // Deslocamento lateral com a bola em jogo: passada de lado, de frente para a rede.
  const wasStrafe = s.anim === "strafe_l" || s.anim === "strafe_r";
  const strafing = s.ready && s.onGround && speed > 0.6 && Math.abs(s.vz) > speed * (wasStrafe ? 0.7 : 0.85);
  const standing = s.anim === "idle" || s.anim === "ready" || s.anim === "turn_l" || s.anim === "turn_r";
  if (isDown(s)) s.targetFacing = s.facing;
  else if (backing || strafing) s.targetFacing = netFacing;
  else if (speed > 0.6) s.targetFacing = Math.atan2(s.vx, s.vz);
  else if (look && !s.locked && standing && Math.hypot(look.x - s.x, look.z - s.z) > 0.4) {
    // Parado: o corpo acompanha a bola, como um jogador em base de espera.
    s.targetFacing = Math.atan2(look.x - s.x, look.z - s.z);
  }
  // Giro gradual, pelo menor caminho
  const diff = wrapAngle(s.targetFacing - s.facing);
  const turning = s.anim === "turn_l" || s.anim === "turn_r";
  const step = (turning ? TURN_STEP_RATE : TURN_RATE) * (s.onGround ? 1 : 0.6) * dt;
  s.facing = wrapAngle(s.facing + Math.max(-step, Math.min(step, diff)));

  // Animação (as de toque têm prioridade até acabarem)
  s.animTime += dt;
  // Golpes têm prioridade até o fim do movimento (cada um tem a sua duração).
  if (s.anim === "shark" && s.animTime > sharkFallAt(s.animLead, s.animContactY, s.fall)) {
    s.anim = s.fall === "side" ? "fall_side" : "fall_front"; s.animTime = 0;
  } else if (s.anim === "fall_side" && s.animTime > FALL_SIDE_TIME) { s.anim = "getup"; s.animTime = 0; }
  const hold = s.anim === "serve" ? 1.1 : s.anim === "kick" ? 0.62 : s.anim.startsWith("touch_") ? 0.6
    : s.anim === "celebrate" ? 0.45 : s.anim === "shark" || s.anim === "fall_side" ? Infinity
    // peitada/ombrada: o corpo fica na pose até voltar para a areia
    : s.anim === "peitada" || s.anim === "ombrada" ? (s.onGround ? 0.12 : Infinity)
    : s.anim === "fall_front" ? FALL_FRONT_TIME : s.anim === "getup" ? GETUP_TIME : 0;
  if (s.animTime > hold) {
    const moving = speed > (s.anim === "run" || s.anim === "run_back" || wasStrafe ? 0.6 : 0.8);
    // Lado do passo em relação ao corpo: direita = (cos f, -sen f) no plano x/z.
    const toRight = s.vx * Math.cos(s.facing) - s.vz * Math.sin(s.facing);
    let next: PlayerAnim;
    if (!s.onGround) next = "jump";
    else if (moving) next = backing ? "run_back" : strafing ? (toRight > 0 ? "strafe_r" : "strafe_l") : "run";
    else if (turning && (Math.abs(diff) > 0.12 || s.animTime < 0.3)) next = s.anim;
    else if (!s.locked && Math.abs(diff) > TURN_STEP_MIN) next = diff > 0 ? "turn_r" : "turn_l";
    else next = s.ready ? "ready" : "idle";
    if (next !== s.anim) { s.anim = next; s.animTime = 0; }
  }
}

/** Gira o corpo para olhar um ponto (ex.: a bola). `instant` = já de frente (posicionamento). */
export function faceTowards(s: PlayerState, x: number, z: number, instant = false): void {
  s.targetFacing = Math.atan2(x - s.x, z - s.z);
  if (instant) s.facing = s.targetFacing;
}

/** @param lead segundos até o contato com a bola (a animação começa antes, no preparo do golpe). */
export function setAnim(s: PlayerState, anim: PlayerState["anim"], lead = 0, contactY = 0): void {
  s.anim = anim;
  s.animTime = 0;
  s.animLead = lead;
  s.animContactY = contactY;
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
