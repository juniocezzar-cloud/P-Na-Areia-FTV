import { COURT, teamSide } from "../config/court";
import { PHYSICS, PLAYER } from "../config/gameplay";
import type { PlayerCommand } from "./PlayerCommand";
import type { PlayerState } from "./PlayerState";

/**
 * Movimento do jogador (cinemático, sem Havok): corrida, pulo e limites de quadra.
 * Lógica pura: recebe estado + comando e atualiza o estado.
 */
/** Velocidade máxima de giro do corpo (rad/s): vira rápido, mas não "teleporta". */
const TURN_RATE = 11;

/**
 * @param look ponto que o jogador acompanha quando está parado (a bola).
 */
export function updatePlayer(s: PlayerState, cmd: PlayerCommand, dt: number, speedFactor = 1, look: { x: number; z: number } | null = null): void {
  // Ações: guardam a intenção por um tempo curto (buffer), facilitando o tempo do toque.
  if (s.cooldown > 0) s.cooldown -= dt;
  if (s.pendingAction) {
    s.pendingTime -= dt;
    s.pressAge += dt;
    if (s.pendingTime <= 0) s.pendingAction = null;
  }
  const pressed = cmd.attack ? "attack" : cmd.pingo ? "pingo" : cmd.touch ? "touch" : null;
  if (pressed) { s.pendingAction = pressed; s.pendingTime = PLAYER.actionBuffer; s.pressAge = 0; }

  // Movimento horizontal com aceleração
  let mx = cmd.moveX, mz = cmd.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (s.locked) { mx = 0; mz = 0; }
  const control = s.onGround ? 1 : 0.35;
  const maxSpeed = PLAYER.runSpeed * speedFactor;
  const tx = mx * maxSpeed, tz = mz * maxSpeed;
  const k = Math.min(1, PLAYER.acceleration * control * dt / maxSpeed);
  s.vx += (tx - s.vx) * k;
  s.vz += (tz - s.vz) * k;

  // Pulo
  if (cmd.jump && s.onGround && !s.locked) {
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
  const backing = speed > 0.6 && s.vx * towardNet < -0.55 * speed;
  if (backing) s.targetFacing = towardNet > 0 ? Math.PI / 2 : -Math.PI / 2;
  else if (speed > 0.6) s.targetFacing = Math.atan2(s.vx, s.vz);
  else if (look && !s.locked && s.anim === "idle" && Math.hypot(look.x - s.x, look.z - s.z) > 0.4) {
    // Parado: o corpo acompanha a bola, como um jogador em base de espera.
    s.targetFacing = Math.atan2(look.x - s.x, look.z - s.z);
  }
  // Giro gradual, pelo menor caminho
  const diff = wrapAngle(s.targetFacing - s.facing);
  const step = TURN_RATE * (s.onGround ? 1 : 0.6) * dt;
  s.facing = wrapAngle(s.facing + Math.max(-step, Math.min(step, diff)));

  // Animação (as de toque têm prioridade até acabarem)
  s.animTime += dt;
  // Golpes têm prioridade até o fim do movimento (cada um tem a sua duração).
  const hold = s.anim === "serve" ? 1.1 : s.anim === "kick" || s.anim === "shark" ? 0.62 : s.anim.startsWith("touch_") ? 0.6 : s.anim === "celebrate" ? 0.45 : 0;
  if (s.animTime > hold) {
    const next = !s.onGround ? "jump" : speed > 0.8 ? (backing ? "run_back" : "run") : "idle";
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
