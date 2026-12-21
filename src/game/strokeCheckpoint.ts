/** Collect each changed mesh once per checkpoint, then save its latest mask. */
export function createStrokeCheckpoint<T>(save: (item: T) => void) {
  const dirty = new Set<T>();
  return {
    mark(item: T) { dirty.add(item); },
    flush() {
      for (const item of dirty) {
        save(item);
        dirty.delete(item);
      }
    },
    clear() { dirty.clear(); },
  };
}
