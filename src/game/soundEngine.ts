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

export type MusicTrackId = 'ambient' | 'workshop' | 'jazzy' | 'poppy' | 'poppy-midpass' | 'quircky';

export interface MusicTrackConfig {
  id: MusicTrackId;
  label: string;
  path: string;
  volume: number;
}

export const MUSIC_TRACKS: readonly MusicTrackConfig[] = [
  { id: 'ambient', label: 'Эмбиент', path: 'music/soma-ambient.mp3', volume: 0.22 },
  { id: 'workshop', label: 'Мастерская', path: 'music/great-so-far.ogg', volume: 0.16 },
  { id: 'jazzy', label: 'Джаз', path: 'music/jazzy-shop.ogg', volume: 0.16 },
  { id: 'poppy', label: 'Поппи', path: 'music/poppy-shop.ogg', volume: 0.15 },
  { id: 'poppy-midpass', label: 'Мидпасс', path: 'music/poppy-shop-midpass.ogg', volume: 0.16 },
  { id: 'quircky', label: 'Пиано', path: 'music/quircky-shop.ogg', volume: 0.16 },
];

export const getMusicTrack = (id: MusicTrackId): MusicTrackConfig =>
  MUSIC_TRACKS.find((track) => track.id === id) ?? MUSIC_TRACKS[0];

export const resolveMusicTargetVolume = (soundEnabled: boolean, musicEnabled: boolean, trackId: MusicTrackId): number =>
  soundEnabled && musicEnabled ? getMusicTrack(trackId).volume : 0;

const publicAsset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private outputNode: AudioNode | null = null;
  private masterGain: GainNode | null = null;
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
  private musicTrack: MusicTrackId = 'ambient';
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmLoadedTrack: MusicTrackId | null = null;
  private bgmFadeTimer: number | null = null;
  private gestureUnlocked = false;

  private ensureContext(): AudioContext | null {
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

      compressor.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.outputNode = compressor;
      this.masterGain = master;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private async loadBuffer(key: SoundKey): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(key);
    if (cached) return cached;
    const inflight = this.loading.get(key);
    if (inflight) return inflight;

    const ctx = this.ensureContext();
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

  setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (enabled) this.gestureUnlocked = true;
    this.syncMusic();
  }

  setMusicTrack(track: MusicTrackId) {
    if (this.musicTrack === track) return;
    this.musicTrack = track;
    this.gestureUnlocked = true;
    this.syncMusic();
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
    const targetVolume = resolveMusicTargetVolume(this.enabled, this.musicEnabled, this.musicTrack);
    if (targetVolume === 0) {
      this.fadeMusicTo(0, true);
      return;
    }
    if (!this.gestureUnlocked) return;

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
          const activeTarget = resolveMusicTargetVolume(this.enabled, this.musicEnabled, this.musicTrack);
          if (activeTarget > 0) this.fadeMusicTo(activeTarget, false);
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
    const out = this.outputNode;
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
    const epoch = ++this.finishEpoch;
    if (modelId === 'camera') void this.loadBuffer('camera-wind');
    this.playOneShot('finish', 0.72, () => {
      if (modelId === 'camera' && this.enabled && this.finishEpoch === epoch) {
        this.playOneShot('camera-wind', 0.65);
      }
    });
  }

  playSwitch() {
    this.finishEpoch++;
    this.stopScrub();
    this.playOneShot('switch', 0.32);
  }

  playUiClick() {
    this.playOneShot('ui-click', 0.42);
  }
}

export const soundEngine = new SoundEngine();
