import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { access } from 'node:fs/promises';

test('music tracks use valid public paths and respect mute/enabled gain rules', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, watch: { ignored: ['**'] } },
  });
  try {
    const mod = await server.ssrLoadModule('/src/game/soundEngine.ts');
    assert.ok(Array.isArray(mod.MUSIC_TRACKS));
    assert.equal(mod.MUSIC_TRACKS.length, 6);
    assert.equal(mod.DEFAULT_MUSIC_TRACK, 'jazzy');
    for (const track of mod.MUSIC_TRACKS) {
      assert.match(track.path, /^music\/[a-z0-9-]+\.(mp3|ogg)$/);
      assert.ok(track.volume > 0 && track.volume <= 0.7);
      await access(`public/${track.path}`);
    }
    for (const [id, oldVolume] of Object.entries({ ambient: 0.22, workshop: 0.35, jazzy: 0.16, poppy: 0.15, 'poppy-midpass': 0.16, quircky: 0.16 })) {
      assert.ok(Math.abs(20 * Math.log10(mod.getMusicTrack(id).volume / oldVolume) - 6) < 1e-10);
    }
    assert.equal(mod.getMusicTrack('ambient').path, 'music/soma-ambient.mp3');
    assert.equal(mod.getMusicTrack('workshop').path, 'music/great-so-far.ogg');
    assert.equal(mod.getMusicTrack('jazzy').path, 'music/jazzy-shop.ogg');
    assert.equal(mod.getMusicTrack('poppy').path, 'music/poppy-shop.ogg');
    assert.equal(mod.getMusicTrack('poppy-midpass').path, 'music/poppy-shop-midpass.ogg');
    assert.equal(mod.getMusicTrack('quircky').path, 'music/quircky-shop.ogg');
    assert.equal(mod.resolveMusicTargetVolume(true, true, 'ambient'), mod.getMusicTrack('ambient').volume);
    assert.equal(mod.resolveMusicTargetVolume(false, true, 'ambient'), 0);
    assert.equal(mod.resolveMusicTargetVolume(true, false, 'ambient'), 0);
    assert.equal(mod.resolveMusicTargetVolume(true, true, 'jazzy', 0.5), mod.getMusicTrack('jazzy').volume * 0.5);
    assert.equal(mod.resolveMusicTargetVolume(true, true, 'jazzy', 0), 0);
    assert.equal(mod.resolveMusicTargetVolume(true, true, 'jazzy', 2), mod.getMusicTrack('jazzy').volume);
    assert.equal(mod.resolveMusicTargetVolume(false, true, 'jazzy', 1), 0);
  } finally {
    await server.close();
  }
});

test('music waits for interaction, starts Jazzy Shop, and fades out when muted', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, watch: { ignored: ['**'] } },
  });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  const created: FakeAudio[] = [];
  class FakeAudio {
    loop = false;
    preload = '';
    volume = 0;
    paused = true;
    src = '';
    currentTime = 0;
    playCalls = 0;
    constructor() { created.push(this); }
    play() { this.paused = false; this.playCalls++; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    setInterval: (fn: () => void) => { const id = ++nextTimer; timers.set(id, fn); return id; },
    clearInterval: (id: number) => timers.delete(id),
  } });
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    soundEngine.setEnabled(true);
    soundEngine.setMusicTrack('jazzy');
    soundEngine.setMusicEnabled(true);
    soundEngine.setMusicVolume(1);
    assert.equal(created.length, 0, 'no autoplay before user interaction');
    soundEngine.unlockAndPreload();
    await Promise.resolve();
    assert.equal(created.length, 1);
    const audio = created[0];
    assert.equal(audio.playCalls, 1);
    assert.equal(audio.loop, true);
    assert.match(audio.src, /music\/jazzy-shop\.ogg$/);
    for (let i = 0; i < 50; i++) for (const fn of [...timers.values()]) fn();
    assert.ok(Math.abs(audio.volume - 0.16 * 10 ** (6 / 20)) < 1e-10);
    soundEngine.setMusicEnabled(false);
    for (let i = 0; i < 50; i++) for (const fn of [...timers.values()]) fn();
    assert.equal(audio.volume, 0);
    assert.equal(audio.paused, true);
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (oldAudio) Object.defineProperty(globalThis, 'Audio', oldAudio);
    else delete (globalThis as { Audio?: unknown }).Audio;
    await server.close();
  }
});

test('completing an object temporarily adds the selected workshop accent', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: { ignored: ['**'] } } });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldFetch = globalThis.fetch;
  const requests: string[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  class FakeContext {
    currentTime = 0;
    state = 'running';
    destination = {};
    createDynamicsCompressor() { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} }; }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    createBufferSource() { return { buffer: null, loop: false, playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {}, onended: null }; }
    decodeAudioData() { return Promise.resolve({ duration: 109.576 }); }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: FakeContext } });
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests.push(decodeURIComponent(String(input)));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) } as Response;
  }) as typeof fetch;
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    soundEngine.setMusicTrack('workshop');
    soundEngine.unlockAndPreload();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(requests.some((url) => url.includes('Base 1 - Piano')));
    assert.ok(!requests.some((url) => url.includes('Base 2 - Glass Xylophone')));
    soundEngine.playFinish('camera');
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(requests.some((url) => url.includes('Base 2 - Glass Xylophone')));
    soundEngine.playSwitch(); // cancels the eight-second accent timer
  } finally {
    globalThis.fetch = oldFetch;
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete (globalThis as { window?: unknown }).window;
    await server.close();
  }
});

test('a pending old track cannot resume after switching to workshop', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: { ignored: ['**'] } } });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  let resolvePlay!: () => void;
  class FakeAudio {
    loop = false; preload = ''; volume = 0; paused = true; src = ''; currentTime = 0;
    play() { this.paused = false; return new Promise<void>((resolve) => { resolvePlay = resolve; }); }
    pause() { this.paused = true; }
  }
  let audio!: FakeAudio;
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: class extends FakeAudio { constructor() { super(); audio = this; } } });
  const timers = new Map<number, () => void>();
  let id = 0;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    setInterval: (fn: () => void) => { timers.set(++id, fn); return id; },
    clearInterval: (key: number) => timers.delete(key),
  } });
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    soundEngine.setMusicTrack('jazzy');
    soundEngine.unlockAndPreload();
    soundEngine.setMusicTrack('workshop');
    resolvePlay();
    await Promise.resolve();
    for (let i = 0; i < 50; i++) for (const fn of [...timers.values()]) fn();
    assert.equal(audio.paused, true);
    assert.equal(audio.volume, 0);
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else delete (globalThis as { window?: unknown }).window;
    if (oldAudio) Object.defineProperty(globalThis, 'Audio', oldAudio); else delete (globalThis as { Audio?: unknown }).Audio;
    await server.close();
  }
});

test('cleaning volume controls its own bus without changing music or other effects', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: { ignored: ['**'] } } });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldFetch = globalThis.fetch;
  const gains: { gain: { value: number; setValueAtTime: (v: number) => void }; connections: unknown[]; connect: (node: unknown) => void }[] = [];
  const param = () => ({ value: 0, setValueAtTime(v: number) { this.value = v; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class FakeContext {
    currentTime = 0; state = 'running'; destination = {};
    createDynamicsCompressor() { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} }; }
    createGain() { const node = { gain: param(), connections: [] as unknown[], connect(target: unknown) { this.connections.push(target); }, disconnect() {} }; gains.push(node); return node; }
    createBufferSource() { return { buffer: null, loop: false, playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {}, onended: null }; }
    decodeAudioData() { return Promise.resolve({ duration: 1 }); }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: FakeContext } });
  globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) } as Response)) as typeof fetch;
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    soundEngine.setScrubVolume(0.3);
    soundEngine.setMusicEnabled(false);
    soundEngine.unlockAndPreload();
    await new Promise((resolve) => setImmediate(resolve));
    const [master, scrub] = gains;
    assert.equal(master.gain.value, 0.85);
    assert.equal(scrub.gain.value, 0.3);
    soundEngine.setScrubVolume(0);
    assert.equal(scrub.gain.value, 0);
    assert.equal(master.gain.value, 0.85);
    soundEngine.setScrubVolume(2);
    assert.equal(scrub.gain.value, 1);
    soundEngine.setScrubVolume(Number.NaN);
    assert.equal(scrub.gain.value, 0);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else delete (globalThis as { window?: unknown }).window;
    await server.close();
  }
});

test('menu prepares intro without playing and reuses it on button press', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: { ignored: ['**'] } } });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldFetch = globalThis.fetch;
  const requests: string[] = [];
  const starts: Array<{ time: number; offset: number }> = [];
  let resumes = 0;
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  class FakeContext {
    currentTime = 0; state = 'suspended'; destination = {}; outputLatency = 0.04;
    resume() { resumes++; this.state = 'running'; return Promise.resolve(); }
    createDynamicsCompressor() { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} }; }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, disconnect() {}, start(time: number, offset: number) { starts.push({ time, offset }); }, stop() {} }; }
    decodeAudioData() { return Promise.resolve({ duration: 109.576 }); }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: FakeContext } });
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests.push(decodeURIComponent(String(input)));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) } as Response;
  }) as typeof fetch;
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    await Promise.all([soundEngine.prepareWorkshopIntro(), soundEngine.prepareWorkshopIntro()]);
    const count = requests.length;
    assert.equal(count, 15, 'two stems and 13 sound effects preloaded once');
    assert.equal(resumes, 0, 'preparation does not unlock audio before interaction');
    assert.equal(starts.length, 0);
    const cue = await soundEngine.startWorkshopIntro();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(resumes, 1);
    assert.equal(requests.length, count, 'start reuses prepared buffers');
    assert.equal(starts.length, 2);
    assert.ok(starts.every(({ offset, time }) => Math.abs(offset - 17.5) < 1e-9 && Math.abs(time - 0.15) < 1e-9));
    assert.ok(Math.abs(cue.time - 0.49) < 1e-9, 'visual cue follows audio output by 300 ms');
  } finally {
    globalThis.fetch = oldFetch;
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else delete (globalThis as { window?: unknown }).window;
    await server.close();
  }
});

test('menu prepares default jazzy track without autoplay and starts it on button press', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: { ignored: ['**'] } } });
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const oldFetch = globalThis.fetch;
  const created: FakeAudio[] = [];
  class FakeAudio {
    loop = false; preload = ''; volume = 0; paused = true; src = ''; currentTime = 0; playCalls = 0;
    constructor() { created.push(this); }
    load() {}
    play() { this.paused = false; this.playCalls++; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  class FakeContext {
    currentTime = 0; state = 'suspended'; destination = {}; outputLatency = 0.04;
    resume() { this.state = 'running'; return Promise.resolve(); }
    createDynamicsCompressor() { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} }; }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, disconnect() {}, start() {}, stop() {} }; }
    decodeAudioData() { return Promise.resolve({ duration: 1 }); }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: FakeContext, setInterval: () => 1, clearInterval() {} } });
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) } as Response)) as typeof fetch;
  try {
    const { soundEngine } = await server.ssrLoadModule('/src/game/soundEngine.ts');
    await soundEngine.prepareIntro();
    assert.equal(created.length, 1);
    assert.match(created[0].src, /music\/jazzy-shop\.ogg$/);
    assert.equal(created[0].playCalls, 0);
    await soundEngine.startIntro();
    assert.equal(created[0].playCalls, 1);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else delete (globalThis as { window?: unknown }).window;
    if (oldAudio) Object.defineProperty(globalThis, 'Audio', oldAudio); else delete (globalThis as { Audio?: unknown }).Audio;
    await server.close();
  }
});
