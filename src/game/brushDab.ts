/** Allows slow, small scrubbing movements on detailed surfaces without painting on every pointer event. */
export function shouldApplyDab(distance: number, spacing: number, elapsedMs: number, detailScrubbing: boolean): boolean {
  return distance >= spacing || (detailScrubbing && elapsedMs >= 80);
}
