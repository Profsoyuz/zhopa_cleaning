export type LeafSpot = {
  id: string;
  rayOrigin: readonly [number, number, number];
  rayDir: readonly [number, number, number];
  scale: number;
  spin: number;
};

/** Wet swamp leaves resting flush on upper & barrel surfaces of camera_only.obj. */
export const CAMERA_LEAF_SPOTS: readonly LeafSpot[] = [
  { id: 'leaf-center', rayOrigin: [-0.04, 2, 0.36], rayDir: [0, -1, 0], scale: 0.48, spin: 0.7 },
  { id: 'leaf-mid-rear', rayOrigin: [-0.50, 2, -0.32], rayDir: [0, -1, 0], scale: 0.50, spin: 2.4 },
  { id: 'leaf-handle', rayOrigin: [0.76, 2, 0.14], rayDir: [0, -1, 0], scale: 0.36, spin: 1.55 },
  { id: 'leaf-back-side', rayOrigin: [-0.88, 2, -0.36], rayDir: [0, -1, 0], scale: 0.44, spin: 4.1 },
  { id: 'leaf-lens-side', rayOrigin: [-1.4, 0.36, 0.95], rayDir: [1, -0.25, 0], scale: 0.40, spin: 0.25 },
];

export const LEAF_FLY_DURATION = 2.8;
export const LEAF_FADE_DURATION = 0.65;
export const LEAF_CLEAN_THRESHOLD = 0.38;

/** Checks cleanliness in a 5-point UV patch; returns true once the slime beneath a leaf is scrubbed enough. */
export function проверитьОчисткуПодЛистом(
  readAlpha: (u: number, v: number) => number,
  u: number,
  v: number,
  threshold = LEAF_CLEAN_THRESHOLD,
): boolean {
  const offset = 0.022;
  const sum =
    readAlpha(u, v) +
    readAlpha(Math.min(1, u + offset), v) +
    readAlpha(Math.max(0, u - offset), v) +
    readAlpha(u, Math.min(1, v + offset)) +
    readAlpha(u, Math.max(0, v - offset));
  return sum / (5 * 255) >= threshold;
}

/** Damped leaf curl/flutter spring when brushed by the sponge before detachment. */
export function обновитьПружинуЛиста(flutter: number, vel: number, delta: number): { flutter: number; vel: number; active: boolean } {
  const dt = Math.max(0, Math.min(delta, 0.05));
  const stiffness = 210;
  const damping = 12;
  const nextVel = (vel - stiffness * flutter * dt) * Math.exp(-damping * dt);
  const nextFlutter = flutter + nextVel * dt;
  if (Math.abs(nextFlutter) < 0.004 && Math.abs(nextVel) < 0.02) {
    return { flutter: 0, vel: 0, active: false };
  }
  return { flutter: nextFlutter, vel: nextVel, active: true };
}

/** Advances one frame of a detached leaf sliding on the camera or falling freely off the edge. */
export function шагПолётаЛиста(
  pos: { x: number; y: number; z: number },
  vel: { x: number; y: number; z: number },
  rot: { x: number; y: number; z: number },
  rotVel: { x: number; y: number; z: number },
  fadeLeft: number,
  clearedBody: boolean,
  onSurface: boolean,
  elapsed: number,
  phase: number,
  delta: number,
): { fadeLeft: number; opacity: number; resting: boolean; done: boolean } {
  const dt = Math.max(0, Math.min(delta, 0.05));
  if (!clearedBody) {
    if (!onSurface) vel.y -= 1.25 * dt;
    const drag = Math.exp(-(onSurface ? 3.4 : 1.6) * dt);
    vel.x *= drag;
    vel.z *= drag;
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;
    pos.z += vel.z * dt;
    rot.x += rotVel.x * dt;
    rot.y += rotVel.y * dt;
    rot.z += rotVel.z * dt;
    if (onSurface) {
      const settle = Math.exp(-5.5 * dt);
      rotVel.x *= drag;
      rotVel.y *= drag;
      rotVel.z *= drag;
      rot.x *= settle;
      rot.z *= settle;
      if (
        Math.hypot(vel.x, vel.z) < 0.02 &&
        Math.abs(vel.y) < 0.02 &&
        Math.abs(rot.x) < 0.015 &&
        Math.abs(rot.z) < 0.015
      ) {
        vel.x = vel.y = vel.z = 0;
        rotVel.x = rotVel.y = rotVel.z = 0;
        rot.x = rot.z = 0;
        return { fadeLeft, opacity: 1, resting: true, done: false };
      }
    }
    return { fadeLeft, opacity: 1, resting: false, done: false };
  }

  vel.y -= 1.15 * dt;
  const airDrag = Math.exp(-1.9 * dt);
  vel.x *= airDrag;
  vel.z *= airDrag;
  const sway = Math.cos(elapsed * 7.5 + phase) * 0.38;
  pos.x += (vel.x + sway * 0.32) * dt;
  pos.y += vel.y * dt;
  pos.z += (vel.z - sway * 0.24) * dt;
  rot.x += rotVel.x * dt;
  rot.y += rotVel.y * dt;
  rot.z += (rotVel.z + sway * 1.4) * dt;

  const nextFade = Math.max(0, fadeLeft - dt);
  const opacity = Math.max(0, Math.min(1, nextFade / LEAF_FADE_DURATION));
  return { fadeLeft: nextFade, opacity, resting: false, done: nextFade <= 0 };
}
