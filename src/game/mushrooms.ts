import * as THREE from 'three';

export type MushroomSpot = {
  id: string;
  rayOrigin: readonly [number, number, number];
  rayDir: readonly [number, number, number];
  scale: number;
  spin: number;
  tilt: number;
};

/** 12 tilted & clustered mushroom anchor rays around camera_only.obj. */
export const CAMERA_MUSHROOM_SPOTS: readonly MushroomSpot[] = [
  { id: 'top-body-main', rayOrigin: [-0.04, 2, -0.56], rayDir: [0, -1, 0], scale: 0.96, spin: 0.35, tilt: 0.14 },
  { id: 'top-body-tiny', rayOrigin: [-0.26, 2, -0.66], rayDir: [0, -1, 0], scale: 0.34, spin: 2.35, tilt: 0.38 },
  { id: 'top-rear', rayOrigin: [-0.68, 2, -0.60], rayDir: [0, -1, 0], scale: 0.44, spin: 1.9, tilt: 0.22 },
  { id: 'lens-top', rayOrigin: [0.52, 2, 0.08], rayDir: [0, -1, 0], scale: 0.46, spin: 3.4, tilt: 0.26 },
  { id: 'roof-ridge', rayOrigin: [-0.28, 0.06, -2], rayDir: [0, 0, 1], scale: 0.50, spin: 0.85, tilt: 0.22 },
  { id: 'upper-ridge-front', rayOrigin: [-0.75, 2, 0.15], rayDir: [0, -1, 0], scale: 0.42, spin: 3.1, tilt: 0.24 },
  { id: 'handle-main', rayOrigin: [-0.44, 2, 0.68], rayDir: [0, -1, 0], scale: 0.42, spin: 4.5, tilt: 0.24 },
  { id: 'handle-outer', rayOrigin: [0.95, 2, 0.06], rayDir: [0, -1, 0], scale: 0.46, spin: 2.6, tilt: 0.18 },
  { id: 'switch-gap', rayOrigin: [-0.36, 2, -0.10], rayDir: [0, -1, 0], scale: 0.30, spin: 4.9, tilt: 0.32 },
  { id: 'lens-glass', rayOrigin: [-0.31, 0.06, 2.5], rayDir: [0, 0, -1], scale: 0.20, spin: 1.2, tilt: 0.22 },
  { id: 'barrel-side-right', rayOrigin: [-2.5, 0.08, -0.58], rayDir: [1, 0, 0], scale: 0.42, spin: 5.4, tilt: 0.24 },
  { id: 'barrel-rim-left', rayOrigin: [-0.85, 1.2, 0.92], rayDir: [0.35, -1, 0], scale: 0.36, spin: 0.7, tilt: 0.26 },
];

export const MUSHROOM_PULL_THRESHOLD_PX = 34;

/** Maps mushroom scale to 0..1 weight factor (tiny 0.20 -> 0, giant 0.96 -> 1). */
export function нормализоватьРазмерГриба(scale: number): number {
  if (!Number.isFinite(scale)) return 0.32;
  return Math.max(0, Math.min(1, (scale - 0.2) / 0.76));
}

/** Scales required screen drag distance with mushroom size so big ones feel heavier. */
export function порогОтрываГриба(scale: number): number {
  const s = Number.isFinite(scale) ? scale : 0.44;
  return Math.round(Math.max(26, Math.min(54, 22 + s * 30)));
}

/** Maps screen drag distance (px) to rubbery stretch, stem bend, and pop trigger. */
export function вычислитьНатяжениеГриба(dragDistPx: number, thresholdPx = MUSHROOM_PULL_THRESHOLD_PX): {
  progress: number;
  stretch: number;
  bendRad: number;
  popped: boolean;
} {
  if (!Number.isFinite(dragDistPx) || dragDistPx <= 0 || thresholdPx <= 0) {
    return { progress: 0, stretch: 0, bendRad: 0, popped: false };
  }
  const raw = dragDistPx / thresholdPx;
  const eased = Math.min(1, 1 - Math.exp(-raw * 1.45) * (1 - Math.min(1, raw) * 0.35));
  const clamped = Math.min(1, raw);
  return {
    progress: clamped,
    stretch: eased * 0.45,
    bendRad: eased * 0.54,
    popped: dragDistPx >= thresholdPx,
  };
}

/** Damped spring-back step when a mushroom is released before popping, scaled by weight. */
export function обновитьПружинуГриба(pull: number, vel: number, delta: number, scale = 0.44): { pull: number; vel: number; active: boolean } {
  const dt = Math.max(0, Math.min(delta, 0.05));
  const sizeNorm = нормализоватьРазмерГриба(scale);
  const stiffness = 245 - sizeNorm * 90;
  const damping = 18.5 - sizeNorm * 5.0;
  const nextVel = (vel - stiffness * pull * dt) * Math.exp(-damping * dt);
  const nextPull = pull + nextVel * dt;
  if (Math.abs(nextPull) < 0.004 && Math.abs(nextVel) < 0.02) {
    return { pull: 0, vel: 0, active: false };
  }
  return { pull: nextPull, vel: nextVel, active: true };
}

const raycaster = new THREE.Raycaster();
const originVec = new THREE.Vector3();
const dirVec = new THREE.Vector3();

/** Finds exact surface attachment point and outward normal on the prepared camera mesh. */
export function найтиТочкуНаПоверхности(
  root: THREE.Object3D,
  rayOrigin: readonly [number, number, number],
  rayDir: readonly [number, number, number],
): { point: THREE.Vector3; normal: THREE.Vector3; hit: THREE.Intersection } | null {
  root.updateMatrixWorld(true);
  originVec.set(rayOrigin[0], rayOrigin[1], rayOrigin[2]);
  dirVec.set(rayDir[0], rayDir[1], rayDir[2]).normalize();
  raycaster.set(originVec, dirVec);
  const hits = raycaster.intersectObject(root, true);
  const hit = hits[0];
  if (!hit || !hit.face) return null;
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
  if (normal.dot(dirVec) > 0) normal.negate();
  return { point: hit.point.clone(), normal, hit };
}
