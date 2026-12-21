import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { DEFAULT_GREAT_SO_FAR_LAYERS, GREAT_SO_FAR_LAYERS, LayeredMusic, layerOffset, resolveGreatSoFarLayers } from '../src/game/layeredMusic.ts';

test('all nine layers exist and only piano is enabled by default', async () => {
  assert.equal(GREAT_SO_FAR_LAYERS.length, 9);
  assert.deepEqual(DEFAULT_GREAT_SO_FAR_LAYERS, ['piano']);
  for (const layer of GREAT_SO_FAR_LAYERS) await access(layer.path);
});

test('layer offset follows the same looping clock', () => {
  assert.equal(layerOffset(10, 10, 100), 0);
  assert.equal(layerOffset(15, 10, 100), 5);
  assert.equal(layerOffset(115, 10, 100), 5);
  assert.equal(layerOffset(0, 10, 100), 90);
  assert.equal(layerOffset(15, 10, 0), 0);
});

test('new layers join the existing timeline and stopping prevents late loads', async () => {
  const oldFetch = globalThis.fetch;
  const sources: Array<{ startAt?: number; offset?: number; stopped: boolean; loop: boolean }> = [];
  const makeGain = () => ({ gain: { value: 0, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} });
  const ctx = {
    currentTime: 10,
    destination: {},
    createGain: makeGain,
    createBufferSource() {
      const source = { buffer: null, loop: false, stopped: false, startAt: 0, offset: -1,
        connect() {}, disconnect() {}, start(time: number, offset: number) { this.startAt = time; this.offset = offset; },
        stop() { this.stopped = true; } };
      sources.push(source); return source;
    },
    decodeAudioData: async () => ({ duration: 100 }),
  };
  globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })) as typeof fetch;
  const player = new LayeredMusic(ctx as unknown as AudioContext, (path) => `/${path}`);
  try {
    player.update(['piano'], 0.16);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sources.length, 1);
    assert.equal(sources[0].offset, 0);
    assert.equal(sources[0].loop, true);
    ctx.currentTime = 15;
    player.update(['piano', 'violin'], 0.16);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sources.length, 2);
    assert.ok(Math.abs(sources[1].offset! - 5) < 1e-9);
    player.update(['piano', 'violin', 'chimes'], 0.16);
    player.stop();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sources.length, 2, 'pending loads do not start after stop');
    assert.ok(sources.every((source) => source.stopped));
  } finally {
    player.stop();
    globalThis.fetch = oldFetch;
  }
});


test('completion adds the glass layer without changing the chosen mix', () => {
  const chosen = ['piano'] as const;
  assert.deepEqual(resolveGreatSoFarLayers(chosen, true), ['piano', 'glass']);
  assert.deepEqual(resolveGreatSoFarLayers(chosen, false), ['piano']);
  assert.deepEqual(resolveGreatSoFarLayers(['piano', 'glass'], true), ['piano', 'glass']);
  assert.deepEqual(chosen, ['piano']);
});

test('preloaded intro layers start at the requested position on one timeline', async () => {
  const oldFetch = globalThis.fetch;
  const starts: Array<{ time: number; offset: number }> = [];
  let fetches = 0;
  const ctx = {
    currentTime: 5, destination: {},
    createGain: () => ({ gain: { value: 0, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
    createBufferSource: () => ({ buffer: null, loop: false, connect() {}, disconnect() {}, stop() {}, start(time: number, offset: number) { starts.push({ time, offset }); } }),
    decodeAudioData: async () => ({ duration: 109.576 }),
  };
  globalThis.fetch = (async () => { fetches++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; }) as typeof fetch;
  const player = new LayeredMusic(ctx as unknown as AudioContext, (id) => id, 17.5);
  try {
    await player.prepare(['piano', 'glass']);
    assert.equal(starts.length, 0, 'preloading does not play audio');
    player.update(['piano', 'glass'], 0.5);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fetches, 2, 'prepared layers are not fetched twice');
    assert.equal(starts.length, 2);
    for (const start of starts) {
      assert.ok(Math.abs(start.offset - 17.5) < 1e-9);
      assert.ok(Math.abs(start.time - 5.05) < 1e-9);
    }
  } finally {
    player.stop();
    globalThis.fetch = oldFetch;
  }
});
