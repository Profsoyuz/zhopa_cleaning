import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModelScene } from '../game/ModelScene';
import { models, палитры, type Палитра } from '../game/models';
import type { Грязь } from '../game/dirtShader';
import { DEFAULT_MUSIC_TRACK, MUSIC_TRACKS, soundEngine, type AudioStartCue, type MusicTrackId } from '../game/soundEngine';
import { DEFAULT_GREAT_SO_FAR_LAYERS, GREAT_SO_FAR_LAYERS, type GreatSoFarLayerId } from '../game/layeredMusic';
import { естьОшибкаХранения } from '../game/cleaningStore';

type PullVisual = { startX: number; startY: number; x: number; y: number; progress: number } | null;

function КурсорКисти({
  radius,
  pickMode = false,
  mushroomHovered = false,
  pullVisualRef,
}: {
  radius: number;
  pickMode?: boolean;
  mushroomHovered?: boolean;
  pullVisualRef: React.MutableRefObject<((visual: PullVisual) => void) | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const lineRef = useRef<SVGLineElement>(null);
  const anchorDotRef = useRef<SVGCircleElement>(null);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    pullVisualRef.current = (visual) => {
      setPulling((prev) => (prev === !!visual ? prev : !!visual));
      const svg = svgRef.current;
      const line = lineRef.current;
      const dot = anchorDotRef.current;
      if (!svg || !line || !dot) return;
      if (!visual) {
        svg.style.opacity = '0';
        return;
      }
      svg.style.opacity = '1';
      line.setAttribute('x1', String(visual.startX));
      line.setAttribute('y1', String(visual.startY));
      line.setAttribute('x2', String(visual.x));
      line.setAttribute('y2', String(visual.y));
      line.style.stroke = visual.progress > 0.7 ? '#d9a441' : '#7b8e6b';
      dot.setAttribute('cx', String(visual.startX));
      dot.setAttribute('cy', String(visual.startY));
    };
    return () => { pullVisualRef.current = null; };
  }, [pullVisualRef]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const element = ref.current;
      if (!element) return;
      const overCanvas = event.target instanceof Element && !!event.target.closest('.game-canvas') && (event.buttons & 2) === 0;
      element.style.opacity = overCanvas ? '1' : '0';
      element.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);

  const brushSize = Math.max(24, Math.min(82, radius * 150));
  const size = pickMode ? (pulling ? 11 : mushroomHovered ? 22 : 16) : brushSize;

  return <>
    <svg ref={svgRef} className="tether-overlay" aria-hidden="true">
      <line ref={lineRef} x1="0" y1="0" x2="0" y2="0" strokeDasharray="4 4" strokeWidth="1.6" strokeLinecap="round" />
      <circle ref={anchorDotRef} cx="0" cy="0" r="3" fill="#f7e7b4" stroke="#7b8e6b" strokeWidth="1.2" />
    </svg>
    <div
      ref={ref}
      className={`brush-cursor ${pickMode ? 'pick-mode' : ''} ${mushroomHovered ? 'hovered' : ''} ${pulling ? 'pulling' : ''}`}
      style={{ width: size, height: size }}
    >
      <i />
    </div>
  </>;
}

export default function App() {
  const [startCue, setStartCue] = useState<AudioStartCue | null>(null);
  const started = startCue !== null;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [preloadAttempt, setPreloadAttempt] = useState(0);
  const [modelIndex, setModelIndex] = useState(0);
  const [dirtByModel, setDirtByModel] = useState<Record<string, Грязь>>({});
  const [radius, setRadius] = useState(0.38);
  const [palette, setPalette] = useState<Палитра>('сумерки');
  const [styled, setStyled] = useState(true);
  const [effects, setEffects] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [musicTrack, setMusicTrack] = useState<MusicTrackId>(DEFAULT_MUSIC_TRACK);
  const [musicVolume, setMusicVolume] = useState(100);
  const [scrubVolume, setScrubVolume] = useState(50);
  const [musicLayers, setMusicLayers] = useState<GreatSoFarLayerId[]>(() => [...DEFAULT_GREAT_SO_FAR_LAYERS]);
  const [celebrationEnabled, setCelebrationEnabled] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reset, setReset] = useState(0);
  const [progress, setProgress] = useState(0);
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [loadStates, setLoadStates] = useState<Record<string, 'loading' | 'ready' | 'error'>>({});
  const [mushroomsByModel, setMushroomsByModel] = useState<Record<string, { remaining: number; total: number }>>({});
  const [mushroomHovered, setMushroomHovered] = useState(false);
  const pullVisualRef = useRef<((visual: PullVisual) => void) | null>(null);
  const [retry, setRetry] = useState(0);
  const [storageError, setStorageError] = useState(естьОшибкаХранения);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [testPercentInput, setTestPercentInput] = useState('80');
  const [testTarget, setTestTarget] = useState<{ value: number; seq: number } | null>(null);
  const debugMode = useMemo(() => import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug'), []);
  const progressByModel = useRef<Record<string, number>>({});
  const slotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const model = models[modelIndex];
  const dirt = dirtByModel[model.id] ?? model.defaultDirt ?? 'слизь';
  const setDirt = (value: Грязь) => setDirtByModel((prev) => ({ ...prev, [model.id]: value }));
  const onProgress = useCallback((value: number) => {
    const cleaned = Math.max(0, Math.min(100, Math.round(value)));
    progressByModel.current[model.id] = cleaned;
    setProgress(cleaned);
    setProgressMap((prev) => (prev[model.id] === cleaned ? prev : { ...prev, [model.id]: cleaned }));
  }, [model.id]);
  const onModelProgress = useCallback((id: string, value: number) => {
    progressByModel.current[id] = value;
    setProgressMap((prev) => prev[id] === value ? prev : { ...prev, [id]: value });
  }, []);
  const onLoadState = useCallback((id: string, state: 'loading' | 'ready' | 'error') => {
    setLoadStates((prev) => prev[id] === state ? prev : { ...prev, [id]: state });
  }, []);
  const onMushroomsChange = useCallback((id: string, remaining: number, total: number) => {
    setMushroomsByModel((prev) => (prev[id]?.remaining === remaining && prev[id]?.total === total ? prev : { ...prev, [id]: { remaining, total } }));
  }, []);
  const onMushroomHover = useCallback((hovered: boolean) => {
    setMushroomHovered(hovered);
  }, []);
  const onPullVisual = useCallback((visual: PullVisual) => {
    pullVisualRef.current?.(visual);
  }, []);
  useEffect(() => {
    const failed = () => setStorageError(true);
    window.addEventListener('cleaning-storage-error', failed);
    if (естьОшибкаХранения()) failed();
    return () => window.removeEventListener('cleaning-storage-error', failed);
  }, []);
  const completedIds = useMemo(
    () => models.filter((item) => (progressMap[item.id] ?? 0) >= 100).map((item) => item.id),
    [progressMap],
  );
  const settings = useMemo(() => ({
    модель: model,
    грязь: dirt,
    грязьПоМоделям: dirtByModel,
    радиус: radius,
    палитра: palette,
    стилизация: styled,
    эффекты: effects,
    сброс: reset,
    завершено: progress >= 100,
    тестПрогресса: testTarget,
    slotRefs,
    hoveredModelId: hoveredId,
    completedIds,
  }), [model, dirt, dirtByModel, radius, palette, styled, effects, reset, progress, testTarget, hoveredId, completedIds]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    soundEngine.setMusicEnabled(musicEnabled);
  }, [musicEnabled]);

  useEffect(() => {
    soundEngine.setMusicTrack(musicTrack);
  }, [musicTrack]);

  useEffect(() => { soundEngine.setScrubVolume(scrubVolume / 100); }, [scrubVolume]);

  useEffect(() => {
    soundEngine.setMusicVolume(musicVolume / 100);
  }, [musicVolume]);

  useEffect(() => { soundEngine.setGreatSoFarLayers(musicLayers); }, [musicLayers]);
  useEffect(() => { soundEngine.setCelebrationEnabled(celebrationEnabled); }, [celebrationEnabled]);

  useEffect(() => {
    let cancelled = false;
    setAudioReady(false);
    soundEngine.prepareWorkshopIntro().then(() => {
      if (!cancelled) setAudioReady(true);
    }).catch(() => {
      if (!cancelled) setStartError(true);
    });
    return () => { cancelled = true; };
  }, [preloadAttempt]);

  const modelLoadingFinished = models.every((item) => loadStates[item.id] === 'ready' || loadStates[item.id] === 'error');
  const initialModelFailed = models.some((item) => loadStates[item.id] === 'error');
  useEffect(() => {
    setSceneReady(false);
    if (!modelLoadingFinished || initialModelFailed) return;
    // Let React commit the loaded objects and the renderer draw them behind the menu.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setSceneReady(true)); });
    return () => { cancelAnimationFrame(firstFrame); cancelAnimationFrame(secondFrame); };
  }, [modelLoadingFinished, initialModelFailed, retry]);

  const changeModel = (index: number) => {
    if (index === modelIndex) return;
    soundEngine.playSwitch();
    setHoveredId(null);
    setProgress(progressByModel.current[models[index].id] ?? 0);
    setTestTarget(null);
    setModelIndex(index);
  };
  const resetDirt = () => {
    soundEngine.playSwitch();
    progressByModel.current[model.id] = 0;
    setProgress(0);
    setProgressMap((prev) => ({ ...prev, [model.id]: 0 }));
    setTestTarget(null);
    setReset((v) => v + 1);
  };
  const applyTestPercent = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = Number(testPercentInput);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(parsed)));
    setTestPercentInput(String(clamped));
    setTestTarget((prev) => ({ value: clamped, seq: (prev?.seq ?? 0) + 1 }));
  };
  const activeMushrooms = mushroomsByModel[model.id];
  const mushroomsPending = (activeMushrooms?.remaining ?? 0) > 0;
  const complete = progress >= 100;

  return <main className="app-shell" style={{ '--wash': палитры[palette].фон, '--accent': палитры[palette].акцент } as React.CSSProperties}>
    <div className="game-content" aria-hidden={!started} ref={(element) => { if (element) element.inert = !started; }}>
    <ModelScene {...settings} onProgress={onProgress} onModelProgress={onModelProgress} onLoadState={onLoadState} onMushroomsChange={onMushroomsChange} onMushroomHover={onMushroomHover} onPullVisual={onPullVisual} retry={retry} startCue={startCue} />
    <div className="game-notices" aria-live="polite">
      {(loadStates[model.id] ?? 'loading') === 'loading' && <p>Загружаем предмет…</p>}
      {loadStates[model.id] === 'error' && <p role="alert">Не удалось загрузить предмет. Проверьте соединение. <button onClick={() => { setLoadStates({}); setRetry((v) => v + 1); }}>Попробовать снова</button></p>}
      {storageError && <p role="alert">Не удалось сохранить прогресс в браузере. До закрытия страницы он останется в памяти.</p>}
    </div>
    <КурсорКисти radius={radius} pickMode={mushroomsPending} mushroomHovered={mushroomHovered} pullVisualRef={pullVisualRef} />
    <header className="topbar">
      <div className="chapter-tag"><span className="tiny-leaf">✳</span> ПОЛЕВЫЕ НАХОДКИ <i>·</i> 01</div>
    </header>

    <section className="object-heading" aria-live="polite">
      <div className="eyebrow">СЕГОДНЯ НА ВЕРСТАКЕ</div>
      <h1>{model.title}</h1><p>{model.subtitle}</p>
    </section>

    <nav className="model-shelf" aria-label="Выбор предмета">
      {models.map((item, i) => {
        const isActive = i === modelIndex;
        const isDone = (progressMap[item.id] ?? 0) >= 100;
        return (
          <button
            key={item.id}
            ref={(el) => { slotRefs.current[item.id] = el; }}
            className={`model-slot ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
            aria-label={item.title}
            aria-pressed={isActive}
            onClick={() => changeModel(i)}
            onMouseEnter={() => { if (!isActive) setHoveredId(item.id); }}
            onMouseLeave={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
            onFocus={() => { if (!isActive) setHoveredId(item.id); }}
            onBlur={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
          >
            {isDone && !isActive && <span className="slot-done" aria-hidden="true" />}
            {!isActive && <span className="slot-tooltip">{item.title}</span>}
          </button>
        );
      })}
    </nav>

    <aside className={`settings-card ${settingsOpen ? 'open' : ''}`}>
      <button className="settings-head" onClick={() => { soundEngine.playUiClick(); setSettingsOpen((v) => !v); }}><span><b>Настройки</b></span><span className="chevron">⌄</span></button>
      {settingsOpen && <div className="settings-body">
        <label className="control-label">Настроение мастерской</label>
        <div className="palette-row">{(['тростник', 'мята', 'сумерки'] as Палитра[]).map((p) => <button key={p} className={`palette-choice ${palette === p ? 'selected' : ''}`} onClick={() => { soundEngine.playUiClick(); setPalette(p); }}><i style={{ background: палитры[p].акцент }} />{p}</button>)}</div>
        <label className="control-label">Что снимаем</label>
        <div className="segmented"><button className={dirt === 'слизь' ? 'chosen' : ''} onClick={() => { soundEngine.playUiClick(); setDirt('слизь'); }}>Слизь</button><button className={dirt === 'пыль' ? 'chosen' : ''} onClick={() => { soundEngine.playUiClick(); setDirt('пыль'); }}>Пыль</button></div>
        <label className="control-label slider-label">Размер кисти <span>{Math.round(radius * 100)}%</span></label>
        <input className="brush-slider" type="range" min="0.11" max="0.38" step="0.01" value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
        <div className="settings-divider" />
        <label className="switch-row"><span>Мягкая стилизация</span><input type="checkbox" checked={styled} onChange={(e) => { soundEngine.playUiClick(); setStyled(e.target.checked); }} /><i /></label>
        <label className="switch-row"><span>Мягкий свет</span><input type="checkbox" checked={effects} onChange={(e) => { soundEngine.playUiClick(); setEffects(e.target.checked); }} /><i /></label>
        <label className="switch-row"><span>Звук</span><input type="checkbox" checked={soundEnabled} onChange={(e) => { const next = e.target.checked; setSoundEnabled(next); if (next) { soundEngine.setEnabled(true); soundEngine.playUiClick(); } }} /><i /></label>
        <label className="switch-row"><span>Музыка</span><input type="checkbox" checked={musicEnabled} disabled={!soundEnabled} onChange={(e) => { const next = e.target.checked; setMusicEnabled(next); if (soundEnabled) soundEngine.playUiClick(); }} /><i /></label>
        {soundEnabled && <>
          <label className="control-label slider-label" htmlFor="scrub-volume">Громкость чистки <span>{scrubVolume}%</span></label>
          <input id="scrub-volume" className="brush-slider" type="range" min="0" max="100" step="1" value={scrubVolume} onChange={(e) => setScrubVolume(Number(e.target.value))} />
        </>}
        {soundEnabled && musicEnabled && <>
          <label className="control-label slider-label" htmlFor="music-volume">Громкость музыки <span>{musicVolume}%</span></label>
          <input id="music-volume" className="brush-slider" type="range" min="0" max="100" step="1" value={musicVolume} onChange={(e) => setMusicVolume(Number(e.target.value))} />
          <label className="control-label">Мелодия</label>
          <div className="segmented segmented-three">{MUSIC_TRACKS.map((track) => <button key={track.id} className={musicTrack === track.id ? 'chosen' : ''} onClick={() => { soundEngine.playUiClick(); setMusicTrack(track.id); }}>{track.label}</button>)}</div>
          {musicTrack === 'workshop' && <fieldset className="music-layers">
            <legend>Слои «Great So Far»</legend>
            {GREAT_SO_FAR_LAYERS.map((layer) => <label key={layer.id} className="layer-choice">
              <input type="checkbox" checked={musicLayers.includes(layer.id)} onChange={(e) => {
                const checked = e.target.checked;
                setMusicLayers((prev) => checked ? [...prev, layer.id] : prev.filter((id) => id !== layer.id));
              }} /> <span>{layer.label}</span>
            </label>)}
            <label className="layer-choice layer-celebration"><input type="checkbox" checked={celebrationEnabled} onChange={(e) => setCelebrationEnabled(e.target.checked)} /> <span>Ксилофон при завершении</span></label>
            <small>Слои загружаются при включении. Первое включение может занять несколько секунд.</small>
          </fieldset>}
          <p className="music-credit">Треки MVNA: <a href="https://tim-reichert.com" target="_blank" rel="noopener noreferrer">Tim Reichert</a> · <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC 4.0</a></p>
        </>}
      </div>}
    </aside>

    <div className="gesture-hint"><span className="mouse-glyph">⌖</span><span><b>ПРАВАЯ КНОПКА</b> вращать <i>·</i> <b>ЛЕВАЯ</b> {mushroomsPending ? 'тянуть грибки' : 'оттирать'}</span></div>

    {mushroomsPending && activeMushrooms && (
      <div className="mushroom-pill" role="status" aria-live="polite">
        Грибочки <b>{activeMushrooms.total - activeMushrooms.remaining} / {activeMushrooms.total}</b>
      </div>
    )}

    <section className={`care-card ${complete ? 'finished' : ''}`} aria-label="Прогресс очистки" aria-live="polite">
      <div className="progress-track" role="progressbar" aria-label="Очистка предмета" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><div className="progress-fill" style={{ width: `${Math.min(100, progress)}%` }} /></div>
      <strong className="progress-percent">{Math.round(progress)}<small>%</small></strong>
      <button onClick={resetDirt} disabled={loadStates[model.id] !== 'ready'} className="reset-button"><span>↺</span> Начать заново</button>
    </section>

    {debugMode && <form className="test-progress-pill" onSubmit={applyTestPercent}>
      <label htmlFor="test-percent-input">Тест %</label>
      <input id="test-percent-input" type="number" min={0} max={100} value={testPercentInput} onChange={(e) => setTestPercentInput(e.target.value)} />
      <button type="submit">Применить</button>
    </form>}

    </div>
    {!started && <div className="start-screen">
      <button className="start-button" disabled={starting || (!startError && !initialModelFailed && (!audioReady || !sceneReady))} onClick={async () => {
        if (startError || initialModelFailed) {
          setStartError(false);
          setLoadStates({});
          setRetry((value) => value + 1);
          setPreloadAttempt((value) => value + 1);
          return;
        }
        setStarting(true);
        setMusicTrack('workshop');
        setMusicLayers(['piano', 'glass']);
        try {
          const cue = await soundEngine.startWorkshopIntro();
          // Keep the menu over the scene until the audio-clock reveal moment.
          await new Promise<void>((resolve) => {
            const wait = () => {
              if (cue.context.currentTime >= cue.time) resolve();
              else requestAnimationFrame(wait);
            };
            wait();
          });
          setStartCue(cue);
        } catch {
          setStartError(true);
        } finally {
          setStarting(false);
        }
      }}>{startError || initialModelFailed ? 'Попробовать снова' : starting || !audioReady || !sceneReady ? 'Загружаем…' : 'Начать'}</button>
      {(startError || initialModelFailed) && <p role="alert">Не удалось загрузить игру. Проверьте соединение и попробуйте снова.</p>}
    </div>}

  </main>;
}
