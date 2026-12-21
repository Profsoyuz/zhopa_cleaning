/** Доля оценённой чистоты, после которой оставшиеся следы убираются автоматически. */
export const ПОРОГ_ЗАВЕРШЕНИЯ = 75;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Приближённая видимая чистота по яркости маски (0..255), включая частичные мазки. */
export function оценитьЧистотуМаски(maskValue: number): number {
  const raw = Math.max(0, Math.min(255, maskValue)) / 255;
  // Следует общей форме двух smoothstep в процедурном шейдере, без шумового сопротивления.
  return smoothstep(0.15, 0.73, smoothstep(0.05, 0.90, raw));
}

/** Показывает оценку или масштабированный прогресс и доводит его до 100% на пороге. */
export function нормализоватьПрогресс(rawPercent: number, threshold = ПОРОГ_ЗАВЕРШЕНИЯ, finishAtDisplayPercent = 100, displayRaw = false): number {
  if (threshold <= 0) return rawPercent > 0 ? 100 : 0;
  if (displayRaw) {
    const clamped = Math.max(0, Math.min(100, rawPercent));
    if (clamped >= threshold) return 100;
    // Do not show the completion threshold before it is reached.
    return Math.min(Math.ceil(threshold) - 1, Math.round(clamped));
  }
  const ratio = Math.max(0, Math.min(1, rawPercent / threshold));
  const displayed = Math.round(ratio * 100);
  if (ratio >= 1 || (finishAtDisplayPercent < 100 && displayed >= finishAtDisplayPercent)) return 100;
  return Math.min(99, displayed);
}

/** Оценивает процент очистки по сумме частично очищенных пробников. */
export function рассчитатьПрогрессОчистки(cleanedCount: number, totalProbes: number, threshold = ПОРОГ_ЗАВЕРШЕНИЯ, finishAtDisplayPercent = 100, displayRaw = false): number {
  if (totalProbes <= 0) return 0;
  return нормализоватьПрогресс((cleanedCount / totalProbes) * 100, threshold, finishAtDisplayPercent, displayRaw);
}
