/** Преобразует сырой процент (0..100) в отображаемый прогресс с авто-добивкой до 100% на пороге завершения. */
export function нормализоватьПрогресс(rawPercent: number, threshold = 90): number {
  const rounded = Math.max(0, Math.min(100, Math.round(rawPercent)));
  return rounded >= threshold ? 100 : rounded;
}

/** Считает процент очистки модели по числу очищенных пробников (достигнув порога — сразу 100%). */
export function рассчитатьПрогрессОчистки(cleanedCount: number, totalProbes: number, threshold = 90): number {
  if (totalProbes <= 0) return 0;
  return нормализоватьПрогресс((cleanedCount / totalProbes) * 100, threshold);
}
