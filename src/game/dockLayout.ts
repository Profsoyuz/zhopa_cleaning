export type Величина3 = { x: number; y: number; z: number };
export type ТрансформацияСлота = {
  position: Величина3;
  scale: number;
  rotationX: number;
  rotationY: number;
};

type RectLike = { left: number; top: number; width: number; height: number };
export type ПараметрыМасштабаСлота = {
  slotHeightPx: number;
  canvasHeightPx: number;
  fovDeg: number;
  distanceFromCamera: number;
  modelScale?: number;
  hoverMix?: number;
};

const IDLE_SLOT_SCALE = 0.04;
const HOVER_SLOT_SCALE = 0.053;

/** Вычисляет безопасную дистанцию левых слотов перед центральной моделью (ближе minDistance). */
export function вычислитьДистанциюСлота(cameraDistance: number): number {
  return Math.max(1.35, Math.min(2.15, cameraDistance * 0.58));
}

/** Вычисляет масштаб мини-модели в слоте под размер экранной кнопки и FOV камеры. */
export function вычислитьМасштабСлота({
  slotHeightPx,
  canvasHeightPx,
  fovDeg,
  distanceFromCamera,
  modelScale = 1,
  hoverMix = 0,
}: ПараметрыМасштабаСлота): number {
  if (slotHeightPx <= 0 || canvasHeightPx <= 0 || distanceFromCamera <= 0 || fovDeg <= 0) {
    return IDLE_SLOT_SCALE;
  }
  const frustumHeight = 2 * distanceFromCamera * Math.tan((fovDeg * Math.PI) / 360);
  const slotWorldHeight = frustumHeight * (slotHeightPx / canvasHeightPx);
  const idleScale = (slotWorldHeight * 0.78) / (2.25 * Math.max(0.2, modelScale));
  const mix = Math.max(0, Math.min(1, hoverMix));
  return idleScale * (1 + 0.32 * mix);
}

/** Делает шаг сглаживания наведения с ограничением delta (устойчиво к пробуждению demand-цикла). */
export function шагСглаживанияНаведения(
  currentMix: number,
  targetMix: number,
  deltaSeconds: number,
  speed = 15,
): number {
  const dt = Math.max(0, Math.min(deltaSeconds, 0.05));
  const diff = targetMix - currentMix;
  if (Math.abs(diff) <= 0.002) return targetMix;
  return currentMix + diff * (1 - Math.exp(-dt * speed));
}

/** Возвращает кубическую ease-out кривую перелёта для [0..1]. */
export function криваяПерелёта(rawT: number): number {
  if (rawT <= 0) return 0;
  if (rawT >= 1) return 1;
  return 1 - (1 - rawT) ** 3;
}

/**
 * Проецирует центр экранного слота в мировую точку на заданной дистанции от камеры.
 */
export function экранВМирСлота(
  slotRect: RectLike,
  canvasRect: RectLike,
  cameraPos: Величина3,
  unproject: (ndcX: number, ndcY: number) => Величина3,
  distanceFromCamera = 3.5,
): Величина3 {
  if (canvasRect.width <= 0 || canvasRect.height <= 0 || slotRect.width <= 0 || slotRect.height <= 0) {
    return { x: 0, y: 0, z: 0 };
  }
  const cx = slotRect.left + slotRect.width * 0.5;
  const cy = slotRect.top + slotRect.height * 0.5;
  const ndcX = ((cx - canvasRect.left) / canvasRect.width) * 2 - 1;
  const ndcY = -((cy - canvasRect.top) / canvasRect.height) * 2 + 1;
  const far = unproject(ndcX, ndcY);
  const dx = far.x - cameraPos.x;
  const dy = far.y - cameraPos.y;
  const dz = far.z - cameraPos.z;
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-6) return { x: cameraPos.x, y: cameraPos.y, z: cameraPos.z };
  const factor = distanceFromCamera / len;
  return {
    x: cameraPos.x + dx * factor,
    y: cameraPos.y + dy * factor,
    z: cameraPos.z + dz * factor,
  };
}

/** Возвращает целевой масштаб мини-модели в слоте при наведении и в покое. */
export function целевойМасштабСлота(hovered: boolean): number {
  return hovered ? HOVER_SLOT_SCALE : IDLE_SLOT_SCALE;
}

/**
 * Интерполирует позицию, масштаб и угол модели при перелёте между левым слотом и центром.
 */
export function интерполироватьПерелёт(
  from: ТрансформацияСлота,
  to: ТрансформацияСлота,
  rawT: number,
  arcLift = 0.32,
  arcDir: Величина3 = { x: 0, y: 0, z: 1 },
): ТрансформацияСлота {
  if (rawT <= 0) return { ...from, position: { ...from.position } };
  if (rawT >= 1) return { ...to, position: { ...to.position } };
  const ease = криваяПерелёта(rawT);
  const lift = Math.sin(Math.PI * ease) * arcLift;
  return {
    position: {
      x: from.position.x + (to.position.x - from.position.x) * ease + arcDir.x * lift,
      y: from.position.y + (to.position.y - from.position.y) * ease + arcDir.y * lift,
      z: from.position.z + (to.position.z - from.position.z) * ease + arcDir.z * lift,
    },
    scale: from.scale + (to.scale - from.scale) * ease,
    rotationX: from.rotationX + (to.rotationX - from.rotationX) * ease,
    rotationY: from.rotationY + (to.rotationY - from.rotationY) * ease,
  };
}
