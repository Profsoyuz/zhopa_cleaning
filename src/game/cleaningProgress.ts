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

/** Отображает прогресс относительно порога, плавно доходя до 100%. */
export function нормализоватьПрогресс(rawPercent: number, threshold = ПОРОГ_ЗАВЕРШЕНИЯ): number {
  if (threshold <= 0) return rawPercent > 0 ? 100 : 0;
  const ratio = Math.max(0, Math.min(1, rawPercent / threshold));
  return ratio >= 1 ? 100 : Math.min(99, Math.round(ratio * 100));
}

/** Оценивает процент очистки по сумме частично очищенных пробников. */
export function рассчитатьПрогрессОчистки(cleanedCount: number, totalProbes: number, threshold = ПОРОГ_ЗАВЕРШЕНИЯ): number {
  if (totalProbes <= 0) return 0;
  return нормализоватьПрогресс((cleanedCount / totalProbes) * 100, threshold);
}
