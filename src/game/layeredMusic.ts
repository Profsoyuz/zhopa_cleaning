/** Layers from the Great So Far pack. All stems share the same timeline. */
export const GREAT_SO_FAR_LAYERS = [
  { id: 'piano', label: 'Пианино', path: 'assets/music/Great So Far/OGG/Great So Far - Base 1 - Piano.ogg', gain: 1 },
  { id: 'glass', label: 'Стеклянный ксилофон', path: 'assets/music/Great So Far/OGG/Great So Far - Base 2 - Glass Xylophone.ogg', gain: 0.45 },
  { id: 'base-choir', label: 'Хор · основа', path: 'assets/music/Great So Far/OGG/Great So Far - Base 3 - Choir.ogg', gain: 0.45 },
  { id: 'lead-guitar', label: 'Гитара · мелодия', path: 'assets/music/Great So Far/OGG/Great So Far - Lead 1 - Guitar.ogg', gain: 0.45 },
  { id: 'violin', label: 'Скрипка', path: 'assets/music/Great So Far/OGG/Great So Far - Lead 2 - Violin.ogg', gain: 0.45 },
  { id: 'lead-choir', label: 'Хор · мелодия', path: 'assets/music/Great So Far/OGG/Great So Far - Lead 3 - Choir.ogg', gain: 0.45 },
  { id: 'support-guitar', label: 'Гитара · акцент', path: 'assets/music/Great So Far/OGG/Great So Far - Supp. 1 - Guitar.ogg', gain: 0.45 },
  { id: 'whistle', label: 'Свист', path: 'assets/music/Great So Far/OGG/Great So Far - Supp. 2 - Whistle Chords.ogg', gain: 0.45 },
  { id: 'chimes', label: 'Колокольчики', path: 'assets/music/Great So Far/OGG/Great So Far - Supp. 3 - Chimes.ogg', gain: 0.45 },
] as const;
export type GreatSoFarLayerId = typeof GREAT_SO_FAR_LAYERS[number]['id'];
export const DEFAULT_GREAT_SO_FAR_LAYERS: readonly GreatSoFarLayerId[] = ['piano'];

/** Temporarily add the glass xylophone without changing the player's selections. */
export function resolveGreatSoFarLayers(selected: readonly GreatSoFarLayerId[], celebrating: boolean): GreatSoFarLayerId[] {
  const layers = new Set(selected);
  if (celebrating) layers.add('glass');
  return [...layers];
}

/** Offset at a future start time on the shared clock; handles starts before the anchor. */
export function layerOffset(startTime: number, anchor: number, duration: number) {
  if (!(duration > 0)) return 0;
  return ((startTime - anchor) % duration + duration) % duration;
}

type LayerNode = { source: AudioBufferSourceNode; gain: GainNode; stopTimer: ReturnType<typeof setTimeout> | null };

/** Lazily loads selected stems, then schedules them against one AudioContext clock. */
export class LayeredMusic {
  private readonly master: GainNode;
  private readonly nodes = new Map<GreatSoFarLayerId, LayerNode>();
  private readonly pending = new Map<GreatSoFarLayerId, Promise<void>>();
  private readonly buffers = new Map<GreatSoFarLayerId, AudioBuffer>();
  private selected = new Set<GreatSoFarLayerId>();
  private anchor: number | null = null;
  private running = false;
  private generation = 0;

  private readonly ctx: AudioContext;
  private readonly assetUrl: (id: GreatSoFarLayerId) => string;

  private readonly initialOffset: number;

  constructor(ctx: AudioContext, assetUrl: (id: GreatSoFarLayerId) => string, initialOffset = 0) {
    this.ctx = ctx;
    this.assetUrl = assetUrl;
    this.initialOffset = Math.max(0, initialOffset);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
  }

  update(selected: readonly GreatSoFarLayerId[], volume: number) {
    if (!this.running) { this.running = true; this.anchor = null; }
    this.selected = new Set(selected);
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), now, 0.3);
    for (const layer of GREAT_SO_FAR_LAYERS) {
      const node = this.nodes.get(layer.id);
      if (this.selected.has(layer.id)) {
        if (node) {
          if (node.stopTimer !== null) clearTimeout(node.stopTimer);
          node.stopTimer = null;
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setTargetAtTime(layer.gain, now, 0.25);
        } else if (!this.pending.has(layer.id)) {
          this.loadLayer(layer);
        }
      } else if (node && node.stopTimer === null) {
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setTargetAtTime(0, now, 0.2);
        node.stopTimer = setTimeout(() => {
          if (this.nodes.get(layer.id) !== node || this.selected.has(layer.id)) return;
          try { node.source.stop(); } catch { /* already stopped */ }
          node.source.disconnect(); node.gain.disconnect();
          this.nodes.delete(layer.id);
        }, 1000);
      }
    }
  }

  /** Load a set of stems before playback so the first musical moment is not delayed by one stem. */
  async prepare(ids: readonly GreatSoFarLayerId[]) {
    await Promise.all(ids.map(async (id) => {
      if (this.buffers.has(id)) return;
      const response = await fetch(this.assetUrl(id));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      this.buffers.set(id, buffer);
    }));
  }

  /** Schedule already decoded intro layers together against the audio clock. */
  startPrepared(ids: readonly GreatSoFarLayerId[], volume: number, start: number) {
    if (this.running || ids.some((id) => !this.buffers.has(id))) throw new Error('Intro layers are not ready');
    this.running = true;
    this.selected = new Set(ids);
    this.anchor = start - this.initialOffset;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime);
    for (const id of ids) {
      const layer = GREAT_SO_FAR_LAYERS.find((item) => item.id === id)!;
      this.startLayer(layer, this.buffers.get(id)!, start, 0.025);
    }
  }

  private startLayer(layer: typeof GREAT_SO_FAR_LAYERS[number], buffer: AudioBuffer, start: number, fade: number) {
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain); gain.connect(this.master);
    if (this.anchor === null) this.anchor = start - this.initialOffset;
    source.start(start, layerOffset(start, this.anchor, buffer.duration));
    gain.gain.setTargetAtTime(layer.gain, start, fade);
    this.nodes.set(layer.id, { source, gain, stopTimer: null });
  }

  private loadLayer(layer: typeof GREAT_SO_FAR_LAYERS[number]) {
    const generation = this.generation;
    const task = (async () => {
      await this.prepare([layer.id]);
      return this.buffers.get(layer.id)!;
    })()
      .then((buffer) => {
        if (!this.running || generation !== this.generation || !this.selected.has(layer.id)) return;
        this.startLayer(layer, buffer, this.ctx.currentTime + 0.05, 0.25);
      })
      .catch((error) => { console.warn(`Could not load music layer ${layer.id}`, error); })
      .finally(() => {
        if (this.pending.get(layer.id) === task) this.pending.delete(layer.id);
      });
    this.pending.set(layer.id, task);
  }

  stop() {
    this.running = false;
    this.generation++;
    this.selected.clear();
    this.pending.clear();
    for (const node of this.nodes.values()) {
      if (node.stopTimer !== null) clearTimeout(node.stopTimer);
      try { node.source.stop(); } catch { /* already stopped */ }
      node.source.disconnect(); node.gain.disconnect();
    }
    this.nodes.clear();
    this.master.disconnect();
  }
}
