import { DEFAULT_GREAT_SO_FAR_LAYERS, LayeredMusic, resolveGreatSoFarLayers, type GreatSoFarLayerId } from './layeredMusic';
import { greatSoFarUrls } from './greatSoFarAssets';
import type { Грязь } from './dirtShader';

type SoundKey =
  | 'dust-1' | 'dust-2' | 'dust-3' | 'dust-4'
  | 'slime-1' | 'slime-2' | 'slime-3' | 'slime-4' | 'slime-5'
  | 'ui-click' | 'switch' | 'finish' | 'camera-wind';

const SOUND_FILES: Record<SoundKey, string> = {
  'dust-1': 'sfx/dust-1.mp3',
  'dust-2': 'sfx/dust-2.mp3',
  'dust-3': 'sfx/dust-3.mp3',
  'dust-4': 'sfx/dust-4.mp3',
  'slime-1': 'sfx/slime-1.mp3',
  'slime-2': 'sfx/slime-2.mp3',
  'slime-3': 'sfx/slime-3.mp3',
  'slime-4': 'sfx/slime-4.mp3',
  'slime-5': 'sfx/slime-5.mp3',
  'ui-click': 'sfx/ui-click.mp3',
  switch: 'sfx/switch.mp3',
  finish: 'sfx/finish.mp3',
  'camera-wind': 'sfx/camera-wind.mp3',
};

const DUST_KEYS: SoundKey[] = ['dust-1', 'dust-2', 'dust-3', 'dust-4'];
const SLIME_KEYS: SoundKey[] = ['slime-1', 'slime-2', 'slime-3', 'slime-4', 'slime-5'];

export type AudioStartCue = { context: AudioContext; time: number };

export type MusicTrackId = 'ambient' | 'workshop' | 'jazzy' | 'poppy' | 'poppy-midpass' | 'quircky';

export const DEFAULT_MUSIC_TRACK: MusicTrackId = 'jazzy';

export interface MusicTrackConfig {
  id: MusicTrackId;
  label: string;
  path: string;
  volume: number;
}

// A shared 6 dB lift preserves the relative balance between tracks.
const MUSIC_GAIN_BOOST = 10 ** (6 / 20);

export const MUSIC_TRACKS: readonly MusicTrackConfig[] = [
  { id: 'ambient', label: 'Эмбиент', path: 'music/soma-ambient.mp3', volume: 0.22 * MUSIC_GAIN_BOOST },
  { id: 'workshop', label: 'Мастерская', path: 'music/great-so-far.ogg', volume: 0.35 * MUSIC_GAIN_BOOST },
  { id: 'jazzy', label: 'Джаз', path: 'music/jazzy-shop.ogg', volume: 0.16 * MUSIC_GAIN_BOOST },
  { id: 'poppy', label: 'Поппи', path: 'music/poppy-shop.ogg', volume: 0.15 * MUSIC_GAIN_BOOST },
  { id: 'poppy-midpass', label: 'Мидпасс', path: 'music/poppy-shop-midpass.ogg', volume: 0.16 * MUSIC_GAIN_BOOST },
  { id: 'quircky', label: 'Пиано', path: 'music/quircky-shop.ogg', volume: 0.16 * MUSIC_GAIN_BOOST },
];

export const getMusicTrack = (id: MusicTrackId): MusicTrackConfig =>
  MUSIC_TRACKS.find((track) => track.id === id) ?? MUSIC_TRACKS[0];

export const resolveMusicTargetVolume = (soundEnabled: boolean, musicEnabled: boolean, trackId: MusicTrackId, musicVolume = 1): number =>
  soundEnabled && musicEnabled ? getMusicTrack(trackId).volume * Math.max(0, Math.min(1, musicVolume)) : 0;

const publicAsset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private outputNode: AudioNode | null = null;
  private masterGain: GainNode | null = null;
  private scrubGain: GainNode | null = null;
  private scrubVolume = 0.5;
  private buffers = new Map<SoundKey, AudioBuffer>();
  private loading = new Map<SoundKey, Promise<AudioBuffer | null>>();
  private activeScrubNodes = new Set<{ gain: GainNode; source: AudioBufferSourceNode }>();
  private finishEpoch = 0;
  private enabled = true;
  private lastScrubAt = 0;
  private lastDustIndex = -1;
  private lastSlimeIndex = -1;
  private preloaded = false;
  private wetRustleBuffer: AudioBuffer | null = null;
  private musicEnabled = true;
  private musicTrack: MusicTrackId = DEFAULT_MUSIC_TRACK;
  private musicVolume = 1;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmLoadedTrack: MusicTrackId | null = null;
  private bgmFadeTimer: number | null = null;
  private gestureUnlocked = false;
  private layeredMusic: LayeredMusic | null = null;
  private introPreparation: Promise<void> | null = null;
  private effectPreparation: Promise<void> | null = null;
  private greatSoFarLayers: GreatSoFarLayerId[] = [...DEFAULT_GREAT_SO_FAR_LAYERS];
  private celebrationEnabled = true;
  private celebrationActive = false;
  private celebrationTimer: ReturnType<typeof setTimeout> | null = null;

  private ensureContext(resume = true): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      const master = ctx.createGain();
      master.gain.value = this.enabled ? 0.85 : 0;

      const scrubGain = ctx.createGain();
      scrubGain.gain.value = this.scrubVolume;
      scrubGain.connect(compressor);
      this.scrubGain = scrubGain;

      compressor.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.outputNode = compressor;
      this.masterGain = master;
    }
    if (resume && this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private async loadBuffer(key: SoundKey, resume = true): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(key);
    if (cached) return cached;
    const inflight = this.loading.get(key);
    if (inflight) return inflight;

    const ctx = this.ensureContext(resume);
    if (!ctx) return null;

    const job = fetch(publicAsset(SOUND_FILES[key]))
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.buffers.set(key, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.loading.delete(key);
      });

    this.loading.set(key, job);
    return job;
  }

  unlockAndPreload() {
    this.gestureUnlocked = true;
    if (!this.enabled) return;
    this.ensureContext();
    this.syncMusic();
    if (this.preloaded) return;
    this.preloaded = true;
    (Object.keys(SOUND_FILES) as SoundKey[]).forEach((key) => {
      void this.loadBuffer(key);
    });
  }

  /** Preload effects and the selected intro track while the menu is visible, without starting playback. */
  prepareIntro(): Promise<void> {
    if (this.musicTrack === 'workshop') return this.prepareWorkshopIntro();
    if (this.effectPreparation) return this.effectPreparation;
    const ctx = this.ensureContext(false);
    if (!ctx) return Promise.reject(new Error('Audio is not available'));
    const audio = this.ensureMusicElement();
    if (audio && this.bgmLoadedTrack !== this.musicTrack) {
      audio.src = publicAsset(getMusicTrack(this.musicTrack).path);
      audio.load?.();
      this.bgmLoadedTrack = this.musicTrack;
    }
    const task = Promise.all(
      (Object.keys(SOUND_FILES) as SoundKey[]).map((key) => this.loadBuffer(key, false)),
    ).then(() => {
      this.preloaded = true;
    }).catch((error) => {
      if (this.effectPreparation === task) this.effectPreparation = null;
      throw error;
    });
    this.effectPreparation = task;
    return task;
  }

  /** Called directly from the start button so the browser starts the active default track cleanly. */
  async startIntro(): Promise<AudioStartCue> {
    if (this.musicTrack === 'workshop') return this.startWorkshopIntro();
    const ctx = this.ensureContext(false);
    if (!ctx) throw new Error('Audio is not available');
    const resume = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    await Promise.all([resume, this.prepareIntro()]);
    if (ctx.state !== 'running') throw new Error('Audio could not start');
    this.gestureUnlocked = true;
    this.syncMusic();
    const outputLatency = Number.isFinite(ctx.outputLatency) ? Math.min(0.2, Math.max(0, ctx.outputLatency)) : 0;
    return { context: ctx, time: ctx.currentTime + outputLatency + 0.15 } satisfies AudioStartCue;
  }

  /** Decode the intro and effects while the menu is visible, without starting playback. */
  prepareWorkshopIntro(): Promise<void> {
    if (this.introPreparation) return this.introPreparation;
    const ctx = this.ensureContext(false);
    if (!ctx) return Promise.reject(new Error('Audio is not available'));
    const player = new LayeredMusic(ctx, (id) => greatSoFarUrls[id], 17.5);
    this.layeredMusic?.stop();
    this.layeredMusic = player;
    const task = Promise.all([
      player.prepare(['piano', 'glass']),
      ...((Object.keys(SOUND_FILES) as SoundKey[]).map((key) => this.loadBuffer(key, false))),
    ]).then(() => {
      if (this.layeredMusic !== player) throw new Error('Music preparation was cancelled');
      this.preloaded = true;
    }).catch((error) => {
      if (this.layeredMusic === player) { player.stop(); this.layeredMusic = null; }
      if (this.introPreparation === task) this.introPreparation = null;
      throw error;
    });
    this.introPreparation = task;
    return task;
  }

  /** Called directly from the start button so the browser can unlock audio. */
  async startWorkshopIntro() {
    const ctx = this.ensureContext(false);
    if (!ctx) throw new Error('Audio is not available');
    // Resume synchronously within the user's gesture, before awaiting anything.
    const resume = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    this.musicTrack = 'workshop';
    this.greatSoFarLayers = ['piano', 'glass'];
    await Promise.all([resume, this.prepareWorkshopIntro()]);
    const player = this.layeredMusic;
    if (!player || ctx.state !== 'running') throw new Error('Audio could not start');
    const startTime = ctx.currentTime + 0.15;
    player.startPrepared(this.greatSoFarLayers, resolveMusicTargetVolume(this.enabled, this.musicEnabled, this.musicTrack, this.musicVolume), startTime);
    this.gestureUnlocked = true;
    // outputLatency is not supported everywhere; never move visuals ahead of the audio clock.
    const outputLatency = Number.isFinite(ctx.outputLatency) ? Math.min(0.2, Math.max(0, ctx.outputLatency)) : 0;
    // Give the music a short head start before revealing the scene.
    return { context: ctx, time: startTime + outputLatency + 0.3 } satisfies AudioStartCue;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.finishEpoch++;
      this.stopScrub();
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setValueAtTime(enabled ? 0.85 : 0, this.ctx.currentTime);
    }
    this.syncMusic();
  }

  setScrubVolume(volume: number) {
    this.scrubVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
    if (this.scrubGain && this.ctx) this.scrubGain.gain.setValueAtTime(this.scrubVolume, this.ctx.currentTime);
  }

  setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    this.syncMusic();
  }

  setMusicVolume(volume: number) {
    this.musicVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
    this.syncMusic();
  }

  setMusicTrack(track: MusicTrackId) {
    if (this.musicTrack === track) return;
    this.clearCelebration();
    this.musicTrack = track;
    this.syncMusic();
  }

  setGreatSoFarLayers(layers: readonly GreatSoFarLayerId[]) {
    if (layers.length === this.greatSoFarLayers.length && layers.every((id, index) => id === this.greatSoFarLayers[index])) return;
    this.greatSoFarLayers = [...layers];
    this.syncMusic();
  }

  setCelebrationEnabled(enabled: boolean) {
    this.celebrationEnabled = enabled;
    if (!enabled) { this.clearCelebration(); this.syncMusic(); }
  }

  private clearCelebration() {
    if (this.celebrationTimer !== null) clearTimeout(this.celebrationTimer);
    this.celebrationTimer = null;
    this.celebrationActive = false;
  }

  private celebrateWithMusic() {
    if (!this.celebrationEnabled || this.musicTrack !== 'workshop' || !this.enabled || !this.musicEnabled || !this.gestureUnlocked || this.musicVolume <= 0) return;
    this.clearCelebration();
    this.celebrationActive = true;
    this.syncMusic();
    this.celebrationTimer = setTimeout(() => {
      this.celebrationTimer = null;
      this.celebrationActive = false;
      this.syncMusic();
    }, 8000);
  }

  private ensureMusicElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.bgmAudio) {
      const audio = new Audio();
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      this.bgmAudio = audio;
    }
    return this.bgmAudio;
  }

  private clearMusicFade() {
    if (this.bgmFadeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }
  }

  private fadeMusicTo(targetVolume: number, pauseWhenZero: boolean) {
    this.clearMusicFade();
    const audio = this.bgmAudio;
    if (!audio || typeof window === 'undefined') return;

    this.bgmFadeTimer = window.setInterval(() => {
      const current = audio.volume;
      const diff = targetVolume - current;
      if (Math.abs(diff) <= 0.015) {
        audio.volume = targetVolume;
        this.clearMusicFade();
        if (pauseWhenZero && targetVolume === 0) audio.pause();
        return;
      }
      audio.volume = Math.max(0, Math.min(1, current + diff * 0.28));
    }, 30);
  }

  private syncMusic() {
    const targetVolume = resolveMusicTargetVolume(this.enabled, this.musicEnabled, this.musicTrack, this.musicVolume);
    if (targetVolume === 0) {
      this.clearCelebration();
      this.layeredMusic?.stop();
      this.layeredMusic = null;
      this.fadeMusicTo(0, true);
      return;
    }
    if (!this.gestureUnlocked) return;

    if (this.musicTrack === 'workshop') {
      if (this.bgmAudio && !this.bgmAudio.paused) this.fadeMusicTo(0, true);
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (!this.layeredMusic) this.layeredMusic = new LayeredMusic(ctx, (id) => greatSoFarUrls[id]);
      this.layeredMusic.update(resolveGreatSoFarLayers(this.greatSoFarLayers, this.celebrationActive), targetVolume);
      return;
    }
    this.layeredMusic?.stop();
    this.layeredMusic = null;
    const audio = this.ensureMusicElement();
    if (!audio) return;

    if (this.bgmLoadedTrack !== this.musicTrack) {
      this.clearMusicFade();
      audio.pause();
      audio.src = publicAsset(getMusicTrack(this.musicTrack).path);
      try {
        audio.currentTime = 0;
      } catch {
        // Игнорируем сброс позиции до загрузки метаданных.
      }
      audio.volume = 0;
      this.bgmLoadedTrack = this.musicTrack;
    }

    if (audio.paused) {
      void audio.play()
        .then(() => {
          const activeTarget = resolveMusicTargetVolume(this.enabled, this.musicEnabled, this.musicTrack, this.musicVolume);
          if (activeTarget > 0 && this.musicTrack !== 'workshop') this.fadeMusicTo(activeTarget, false);
          else audio.pause();
        })
        .catch(() => {
          // Автовоспроизведение может быть отложено браузером до жеста пользователя.
        });
      return;
    }

    this.fadeMusicTo(targetVolume, false);
  }

  private pickNonRepeating(pool: SoundKey[], kind: Грязь): SoundKey {
    const last = kind === 'пыль' ? this.lastDustIndex : this.lastSlimeIndex;
    let next = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && next === last) {
      next = (next + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
    }
    if (kind === 'пыль') this.lastDustIndex = next;
    else this.lastSlimeIndex = next;
    return pool[next];
  }

  playScrub(dirt: Грязь, speedFactor = 1, isCleanSurface = false) {
    if (!this.enabled) return;
    const nowMs = performance.now();
    const clampedSpeed = Math.max(0.35, Math.min(1.3, speedFactor));
    const cooldown = 185 - (clampedSpeed - 0.35) * 60;
    if (nowMs - this.lastScrubAt < cooldown) return;
    this.lastScrubAt = nowMs;

    this.unlockAndPreload();
    const ctx = this.ctx;
    const out = this.scrubGain;
    if (!ctx || !out) return;

    const key = this.pickNonRepeating(dirt === 'пыль' ? DUST_KEYS : SLIME_KEYS, dirt);
    const buffer = this.buffers.get(key);
    if (!buffer) {
      void this.loadBuffer(key);
      return;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const isSlime = dirt === 'слизь';
    const speedPitch = 0.90 + clampedSpeed * 0.14;
    const randomPitch = isSlime ? 0.84 + Math.random() * 0.18 : 0.88 + Math.random() * 0.26;
    source.playbackRate.value = speedPitch * randomPitch * (isCleanSurface ? 1.05 : 1);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = isSlime ? 0.65 : 0.8;
    const baseCutoff = isSlime
      ? (isCleanSurface ? 1100 : 1550)
      : (isCleanSurface ? 2200 : 6600);
    filter.frequency.value = baseCutoff * (0.78 + Math.random() * 0.42);

    const gain = ctx.createGain();
    const randomGain = 0.85 + Math.random() * 0.30;
    const baseVolume = (isCleanSurface ? 0.22 : 0.46) * (0.75 + clampedSpeed * 0.25) * randomGain;
    const now = ctx.currentTime;
    const attack = isSlime ? 0.024 : 0.018;
    const duration = Math.min(buffer.duration, 0.36);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(baseVolume, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    const entry = { gain, source };
    this.activeScrubNodes.add(entry);
    source.onended = () => { this.activeScrubNodes.delete(entry); };
    source.start(now);
    source.stop(now + Math.min(buffer.duration, 0.34));

    if (isSlime) this.playWetRustle(ctx, out, now, duration, baseVolume * (isCleanSurface ? 0.06 : 0.18));
  }

  private getWetRustleBuffer(ctx: AudioContext): AudioBuffer {
    if (this.wetRustleBuffer && this.wetRustleBuffer.sampleRate === ctx.sampleRate) {
      return this.wetRustleBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.42);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      const env = Math.sin((Math.PI * i) / length);
      data[i] = (b0 + b1 + b2) * 0.6 * env;
    }
    this.wetRustleBuffer = buf;
    return buf;
  }

  private playWetRustle(ctx: AudioContext, out: AudioNode, now: number, duration: number, volume: number) {
    const src = ctx.createBufferSource();
    src.buffer = this.getWetRustleBuffer(ctx);

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 540 + Math.random() * 260;
    band.Q.value = 1.05;

    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 1350;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.002, volume), now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(band);
    band.connect(soften);
    soften.connect(gain);
    gain.connect(out);

    const rustleEntry = { gain, source: src };
    this.activeScrubNodes.add(rustleEntry);
    src.onended = () => { this.activeScrubNodes.delete(rustleEntry); };
    src.start(now, Math.random() * 0.08);
    src.stop(now + Math.min(0.34, duration));
  }

  stopScrub() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.activeScrubNodes.forEach(({ gain, source }) => {
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        source.stop(now + 0.065);
      } catch {
        // Игнорируем уже остановившийся источник.
      }
    });
    this.activeScrubNodes.clear();
  }

  private playOneShot(key: SoundKey, volume: number, onEnded?: () => void) {
    if (!this.enabled) return;
    this.unlockAndPreload();
    const ctx = this.ctx;
    const out = this.outputNode;
    if (!ctx || !out) return;

    const trigger = (buffer: AudioBuffer | null) => {
      if (!buffer || !this.enabled || !this.ctx || !this.outputNode) return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(this.outputNode);
      if (onEnded) source.onended = onEnded;
      source.start();
    };

    const cached = this.buffers.get(key);
    if (cached) trigger(cached);
    else void this.loadBuffer(key).then(trigger);
  }

  playFinish(modelId?: string) {
    this.stopScrub();
    this.celebrateWithMusic();
    const epoch = ++this.finishEpoch;
    if (modelId === 'camera') void this.loadBuffer('camera-wind');
    this.playOneShot('finish', 0.55, () => {
      if (modelId === 'camera' && this.enabled && this.finishEpoch === epoch) {
        this.playOneShot('camera-wind', 0.65);
      }
    });
  }

  playSwitch() {
    this.clearCelebration();
    this.syncMusic();
    this.finishEpoch++;
    this.stopScrub();
    this.playOneShot('switch', 0.32);
  }

  /** Stop old audio when Vite replaces this module during a live preview. */
  dispose() {
    this.enabled = false;
    this.musicEnabled = false;
    this.finishEpoch++;
    this.clearCelebration();
    this.clearMusicFade();
    this.stopScrub();
    this.layeredMusic?.stop();
    this.layeredMusic = null;
    this.bgmAudio?.pause();
    if (this.ctx) void this.ctx.close();
  }

  playUiClick() {
    this.playOneShot('ui-click', 0.42);
  }

  /** Tactile organic pop scaled by mushroom size, plus a gentle unlock chime on the last one. */
  playMushroomPop(isLast = false, scale = 0.44) {
    if (!this.enabled) return;
    this.unlockAndPreload();
    const ctx = this.ctx;
    const out = this.outputNode;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const sizeNorm = Number.isFinite(scale) ? Math.max(0, Math.min(1, (scale - 0.2) / 0.76)) : 0.32;
    const sizePitch = 1.24 - sizeNorm * 0.56;
    const pitch = sizePitch * (0.94 + Math.random() * 0.12);
    const popDuration = 0.08 + sizeNorm * 0.055;
    const popGain = 0.20 + sizeNorm * 0.10;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(580 * pitch, now + popDuration * 0.3);
    osc.frequency.exponentialRampToValueAtTime(175 * pitch, now + popDuration * 0.92);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(popGain, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + popDuration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + popDuration + 0.01);

    if (isLast) {
      [523.25, 659.25].forEach((freq, i) => {
        const noteOsc = ctx.createOscillator();
        noteOsc.type = 'sine';
        const t = now + 0.08 + i * 0.075;
        noteOsc.frequency.setValueAtTime(freq, t);
        const noteGain = ctx.createGain();
        noteGain.gain.setValueAtTime(0.001, t);
        noteGain.gain.linearRampToValueAtTime(0.14, t + 0.015);
        noteGain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        noteOsc.connect(noteGain);
        noteGain.connect(out);
        noteOsc.start(t);
        noteOsc.stop(t + 0.44);
      });
    }
  }

  /** Soft papery-damp rustle when a wet swamp leaf unpeels during cleaning. */
  playLeafPeel() {
    if (!this.enabled) return;
    this.unlockAndPreload();
    const ctx = this.ctx;
    const out = this.outputNode;
    if (!ctx || !out) return;

    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.14));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.09 * white) / 1.09;
      data[i] = (white * 0.55 + last * 1.4) * Math.sin((i / length) * Math.PI);
    }

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = 1650 + Math.random() * 450;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(750, now + 0.13);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.135);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + 0.14);
  }
}

export const soundEngine = new SoundEngine();

if (import.meta.hot) import.meta.hot.dispose(() => soundEngine.dispose());
