import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModelScene } from '../game/ModelScene';
import { models, палитры, type Палитра } from '../game/models';
import type { Грязь } from '../game/dirtShader';

function КурсорКисти({ radius }: { radius: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const element = ref.current;
      if (!element) return;
      const overCanvas = event.target instanceof Element && !!event.target.closest('.game-canvas');
      element.style.opacity = overCanvas ? '1' : '0';
      element.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);
  const size = Math.max(24, Math.min(82, radius * 150));
  return <div ref={ref} className="brush-cursor" style={{ width: size, height: size }}><i /></div>;
}

export default function App() {
  const [modelIndex, setModelIndex] = useState(0);
  const [dirt, setDirt] = useState<Грязь>('слизь');
  const [radius, setRadius] = useState(0.2);
  const [palette, setPalette] = useState<Палитра>('тростник');
  const [styled, setStyled] = useState(true);
  const [effects, setEffects] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reset, setReset] = useState(0);
  const [progress, setProgress] = useState(0);
  const onProgress = useCallback((value: number) => setProgress((old) => Math.max(old, value >= 95 ? 95 : value)), []);
  const model = models[modelIndex];
  const settings = useMemo(() => ({ модель: model, грязь: dirt, радиус: radius, палитра: palette, стилизация: styled, эффекты: effects, сброс: reset, завершено: progress >= 95 }), [model, dirt, radius, palette, styled, effects, reset, progress]);

  const changeModel = (index: number) => { setModelIndex(index); setProgress(0); setReset((v) => v + 1); };
  const resetDirt = () => { setProgress(0); setReset((v) => v + 1); };
  const complete = progress >= 95;

  return <main className="app-shell" style={{ '--wash': палитры[palette].фон, '--accent': палитры[palette].акцент } as React.CSSProperties}>
    <ModelScene {...settings} onProgress={onProgress} />
    <КурсорКисти radius={radius} />
    <header className="topbar">
      <div className="chapter-tag"><span className="tiny-leaf">✳</span> ПОЛЕВЫЕ НАХОДКИ <i>·</i> 01</div>
    </header>

    <section className="object-heading" aria-live="polite">
      <div className="eyebrow">СЕГОДНЯ НА ВЕРСТАКЕ</div>
      <h1>{model.title}</h1><p>{model.subtitle}</p>
    </section>

    <nav className="model-dock" aria-label="Выбор предмета">
      {models.map((item, i) => <button key={item.id} className={`model-tab ${i === modelIndex ? 'active' : ''}`} onClick={() => changeModel(i)}>
        <span className="model-tab-index">0{i + 1}</span><span>{item.title}</span>{i === modelIndex && <span className="tab-dot" />}
      </button>)}
    </nav>

    <aside className={`settings-card ${settingsOpen ? 'open' : ''}`}>
      <button className="settings-head" onClick={() => setSettingsOpen((v) => !v)}><span><b>Настройки ухода</b><small>Подстройте мастерскую</small></span><span className="chevron">⌄</span></button>
      {settingsOpen && <div className="settings-body">
        <label className="control-label">Настроение мастерской</label>
        <div className="palette-row">{(['тростник', 'мята', 'сумерки'] as Палитра[]).map((p) => <button key={p} className={`palette-choice ${palette === p ? 'selected' : ''}`} onClick={() => setPalette(p)}><i style={{ background: палитры[p].акцент }} />{p}</button>)}</div>
        <label className="control-label">Что снимаем</label>
        <div className="segmented"><button className={dirt === 'слизь' ? 'chosen' : ''} onClick={() => setDirt('слизь')}>Слизь</button><button className={dirt === 'пыль' ? 'chosen' : ''} onClick={() => setDirt('пыль')}>Пыль</button></div>
        <label className="control-label slider-label">Размер кисти <span>{Math.round(radius * 100)}%</span></label>
        <input className="brush-slider" type="range" min="0.11" max="0.38" step="0.01" value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
        <div className="settings-divider" />
        <label className="switch-row"><span>Мягкая стилизация</span><input type="checkbox" checked={styled} onChange={(e) => setStyled(e.target.checked)} /><i /></label>
        <label className="switch-row"><span>Мягкий свет</span><input type="checkbox" checked={effects} onChange={(e) => setEffects(e.target.checked)} /><i /></label>
      </div>}
    </aside>

    <div className="gesture-hint"><span className="mouse-glyph">⌖</span><span><b>ПРАВАЯ КНОПКА</b> вращать <i>·</i> <b>ЛЕВАЯ</b> оттирать</span></div>

    <section className={`care-card ${complete ? 'finished' : ''}`} aria-live="polite">
      <div className="care-top"><span className="care-icon">{complete ? '✦' : '◌'}</span><div className="care-copy"><b>{complete ? 'Чистая находка!' : 'Осталось совсем немного'}</b><small>{complete ? 'Можно любоваться со всех сторон' : 'Ведите кистью по поверхности предмета'}</small></div><strong>{Math.round(progress)}<small>%</small></strong></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
      <div className="care-bottom"><span>{complete ? 'Работа завершена' : dirt === 'слизь' ? 'Влажная очистка' : 'Сухая очистка'}</span><button onClick={resetDirt} className="reset-button"><span>↺</span> Начать заново</button></div>
    </section>

  </main>;
}
