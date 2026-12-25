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

export const LEAF_FLY_DURATION = 0.78;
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

/** Advances one frame of the detached leaf fluttering off the camera. */
export function шагПолётаЛиста(
  pos: { x: number; y: number; z: number },
  vel: { x: number; y: number; z: number },
  rot: { x: number; y: number; z: number },
  rotVel: { x: number; y: number; z: number },
  life: number,
  delta: number,
): { life: number; scaleFactor: number; done: boolean } {
  const dt = Math.max(0, Math.min(delta, 0.05));
  const nextLife = Math.max(0, life - dt);
  vel.y -= 1.35 * dt;
  const drag = Math.exp(-2.2 * dt);
  vel.x *= drag;
  vel.z *= drag;
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
  rot.x += rotVel.x * dt;
  rot.y += rotVel.y * dt;
  rot.z += rotVel.z * dt;
  const scaleFactor = nextLife > 0.34 ? 1 : Math.max(0, nextLife / 0.34);
  return { life: nextLife, scaleFactor, done: nextLife <= 0 };
}
