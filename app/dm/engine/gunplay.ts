import type { Vec3, WeaponDef } from "../../cs2/engine/types.ts";

const SPRAY_YAW = [0, -0.32, -0.58, -0.26, 0.18, 0.62, 0.85, 0.42, -0.22, -0.73];
export const FIRE_BUFFER_SEC = 0.12;
export const SPRAY_RESET_SEC = 0.26;
export const DASH_COOLDOWN_SEC = 1.6;
export const DASH_DURATION_SEC = 0.2;
export const DASH_SPEED = 14.8;
export const SLIDE_DURATION_SEC = 0.34;
export const SLIDE_SPEED = 12.2;

export function updatePlanarVelocity(
  velocity: Vec3,
  wishX: number,
  wishZ: number,
  maxSpeed: number,
  grounded: boolean,
  dt: number,
): void {
  const speed = Math.hypot(velocity.x, velocity.z);
  const hasInput = wishX !== 0 || wishZ !== 0;
  const reversing = velocity.x * wishX + velocity.z * wishZ < 0;

  if (grounded && speed > 0) {
    const braking = !hasInput || reversing;
    const decel = braking ? 14 : 5.5;
    const nextSpeed = Math.max(0, speed - Math.max(speed, 2.2) * decel * dt);
    const scale = nextSpeed / speed;
    velocity.x *= scale;
    velocity.z *= scale;
  }

  if (!hasInput) return;
  const wishSpeed = grounded ? maxSpeed : Math.min(maxSpeed, 2.8);
  const projectedSpeed = velocity.x * wishX + velocity.z * wishZ;
  const accel = grounded ? 15 : 5.2;
  const gain = Math.max(0, Math.min(wishSpeed - projectedSpeed, accel * wishSpeed * dt));
  velocity.x += wishX * gain;
  velocity.z += wishZ * gain;
}

export function shotSpread(
  weapon: WeaponDef,
  speed: number,
  grounded: boolean,
  crouching: boolean,
  scoped: boolean,
  bloom: number,
  aimBlend = 0,
): number {
  if (weapon.isMelee) return 0;
  const move = Math.min(1, Math.max(0, (speed - 0.65) / (4.5 * weapon.moveSpeedMult)));
  const aimScale = 1 - aimBlend * (weapon.pellets > 1 ? 0.12 : 0.55);
  const base = weapon.id === "awp" ? (scoped ? 0.001 : 0.034) : weapon.spreadBase * aimScale;
  return base * (grounded && crouching ? 0.8 : 1)
    + weapon.spreadMove * move * (1 - aimBlend * 0.38)
    + (grounded ? 0 : 0.045 + weapon.spreadMove * 0.4)
    + bloom;
}

export function sprayYaw(shotIndex: number): number {
  return SPRAY_YAW[shotIndex % SPRAY_YAW.length];
}
