import { readPreference } from '../utils/preferences';
import { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { useBoardStore } from '../store/board';
import { drawBackground, grids, textures } from '../workspace/background';
import { defaultSettings, type WorkspaceSettings, type PersonalSettings } from '../workspace/settings';
import { Dialog, Choice, Range, Toggle } from '../workspace/Dialog';

function Sample({ settings, title, active, pick }: {
  settings: WorkspaceSettings; title: string; active: boolean; pick: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    drawBackground(ref.current!.getContext('2d')!, { x: 100, y: 40, scale: 1 }, 200, 80, settings);
  }, [settings]);
  return <button type="button" className="ws-sample" aria-pressed={active} onClick={pick}>
    <canvas ref={ref} width={200} height={80}/><span>{title}</span>{active && <Check size={18}/>}
  </button>;
}

const colorKey = 'vinee:recent-paper-colors';
function recentColors(): string[] {
  try {
    const values: unknown = JSON.parse(readPreference(colorKey) ?? '[]');
    if (Array.isArray(values)) return values.filter(c => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c)).slice(0, 7);
  } catch { /* Storage is optional. */ }
  return [];
}

function ColorPicker({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  return <div className="ws-field">{label}<div className="ws-color">
    <input type="color" aria-label={label} value={value} onChange={e => onChange(e.target.value)}/>
    <input key={value} aria-label={label + ' HEX'} defaultValue={value} maxLength={7}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={e => {
        const color = '#' + e.target.value.trim().replace(/^#/, '');
        if (/^#[0-9a-f]{6}$/i.test(color)) onChange(color);
        else e.target.value = value;
      }}/>
  </div></div>;
}

const personalChecks = {
  cursors: 'Курсоры участников', names: 'Имена участников', snapObjects: 'Привязка к объектам',
  guides: 'Направляющие', minimap: 'Мини-карта', hideToolbar: 'Свернуть инструменты',
} as const;

export function BoardSettings({ onClose, onSave, onPage, anchor, page = 0 }: {
  onClose: () => void;
  onSave: (settings: WorkspaceSettings) => void;
  onPage: (index: number) => void;
  page?: number;
  anchor?:HTMLElement;
}) {
  const settings = useBoardStore(s => s.settings);
  const personal = useBoardStore(s => s.personal);
  const setPersonal = useBoardStore(s => s.setPersonal);
  const owner = useBoardStore(s => s.isOwner);
  const [shared, setShared] = useState(settings);
  const [mine, setMine] = useState(personal);
  const [tab, setTab] = useState(owner ? 'background' : 'personal');
  const [targetPage, setTargetPage] = useState(page);
  const [recent] = useState(recentColors);
  const edit = (patch: Partial<WorkspaceSettings>) => setShared(prev => ({ ...prev, ...patch }));
  const local = (patch: Partial<PersonalSettings>) => setMine(prev => ({ ...prev, ...patch }));
  const save = () => {
    setPersonal(mine);
    if (owner && shared !== settings) {
      onSave(shared);
      const colors = [...new Set([shared.background, shared.gridColor, ...recent])].slice(0, 7);
      try { localStorage.setItem(colorKey, JSON.stringify(colors)); } catch { /* Incognito. */ }
    }
    if (shared.mode === 'document' && (page !== targetPage || settings !== shared)) onPage(targetPage);
    onClose();
  };
  return <Dialog title="Настройки доски" anchor={anchor} onClose={onClose} footer={<>
    <button className="btn-secondary" onClick={onClose}>Отмена</button>
    <button className="btn-primary" onClick={save}>Применить</button>
  </>}>
    <nav className="ws-tabs">
      <button aria-pressed={tab === 'background'} onClick={() => setTab('background')}>Доска</button>
      <button aria-pressed={tab === 'personal'} onClick={() => setTab('personal')}>Личные настройки</button>
    </nav>
    {tab === 'background' ? <>
      <p className="ws-note">{owner ? 'Оформление доски видят все участники.' : 'Общее оформление меняет владелец доски.'}</p>
      <fieldset disabled={!owner}>
        <div className="ws-row"><h3>Расположение</h3><div className="ws-tabs">
          <button aria-pressed={shared.mode === 'infinite'} onClick={() => edit({ mode: 'infinite' })}>Холст</button>
          <button aria-pressed={shared.mode === 'document'} onClick={() => edit({ mode: 'document' })}>Страницы</button>
        </div></div>
        {shared.mode === 'document' && <div className="ws-cols">
          <Choice label="Формат" value={shared.paper} options={{ A4: 'A4', A3: 'A3', A5: 'A5' }} onChange={paper => edit({ paper })}/>
          <Choice label="Ориентация" value={shared.landscape ? 'wide' : 'tall'} options={{ tall: 'Книжная', wide: 'Альбомная' }} onChange={id => edit({ landscape: id === 'wide' })}/>
        </div>}
      </fieldset>
      {shared.mode === 'document' && <div className="ws-row">
        <label className="ws-field">Перейти на страницу
          <select value={targetPage} onChange={e => setTargetPage(Number(e.target.value))}>
            {Array.from({ length: shared.pages }, (_, i) => <option value={i} key={i}>{i + 1} из {shared.pages}</option>)}
          </select>
        </label>
        {owner && <button className="btn-secondary" disabled={shared.pages >= 100} onClick={() => { edit({ pages: shared.pages + 1 }); setTargetPage(shared.pages); }}>
          <Plus size={16}/>Добавить страницу
        </button>}
      </div>}
      <fieldset disabled={!owner}>
        <div className="ws-row"><h3>Сетка</h3><Toggle label="Адаптивный шаг" checked={shared.adaptive} onChange={adaptive => edit({ adaptive, grid: !adaptive && shared.grid === 'adaptive' ? 'squares' : shared.grid })}/></div>
        <div className="ws-samples">
          {(Object.keys(grids) as WorkspaceSettings['grid'][]).map(grid => {
            const preset = { ...defaultSettings, grid, cell: grid === 'graph' ? 32 : 16, subdivisions: grid === 'graph' ? 5 : 1, gridOpacity: 0.6 };
            return <Sample key={grid} settings={preset} title={grids[grid]} active={grid === shared.grid}
              pick={() => edit({ grid, adaptive: grid === 'adaptive', subdivisions: preset.subdivisions,
                ...(grid === 'graph' ? { cell: 40, major: 5 } : {}) })}/>;
          })}
        </div>
        {shared.grid !== 'none' && <div className="ws-cols">
          <ColorPicker label="Цвет линий" value={shared.gridColor} onChange={gridColor => edit({ gridColor })}/>
          <Range label="Размер клетки" min={4} max={256} step={1} value={shared.cell} unit=" px" onChange={cell => edit({ cell })}/>
          <Range label="Толщина" min={0.1} max={5} step={0.1} value={shared.gridWidth} unit=" px" onChange={gridWidth => edit({ gridWidth })}/>
          <Range label="Непрозрачность" value={shared.gridOpacity} onChange={gridOpacity => edit({ gridOpacity })}/>
          <Range label="Основная линия через" value={shared.major} min={2} max={20} step={1} unit=" кл." onChange={major => edit({ major })}/>
          <Range label="Делений в клетке" value={shared.subdivisions} min={1} max={10} step={1} unit="" onChange={subdivisions => edit({ subdivisions })}/>
          <Toggle label="Привязка к сетке" checked={shared.snapGrid} onChange={snapGrid => edit({ snapGrid })}/>
        </div>}
        <h3>Цвет и фактура</h3>
        <div className="ws-samples">
          {(Object.keys(textures) as WorkspaceSettings['texture'][]).map(texture => {
            const [label, color] = textures[texture];
            const background = texture === 'plain' ? shared.background : color;
            return <Sample key={texture} settings={{ ...defaultSettings, grid: 'none', texture, background, intensity: shared.intensity }}
              active={texture === shared.texture} title={label} pick={() => { edit({ texture, background }); local({ theme: 'custom' }); }}/>;
          })}
        </div>
        <div className="ws-cols">
          <ColorPicker label="Цвет фона" value={shared.background} onChange={background => { edit({ background, texture: 'plain' }); local({ theme: 'custom' }); }}/>
          <Range label="Интенсивность фактуры" value={shared.intensity} onChange={intensity => edit({ intensity })}/>
        </div>
        <div className="ws-palette">
          {[...new Set([...recent, '#fcfbf8', '#f7e5df', '#edf2e8', '#e4eff7', '#fff2d6', '#342f2a'])].slice(0, 10).map(background =>
            <button key={background} title={background} style={{ background }} aria-label={'Цвет ' + background}
              onClick={() => { edit({ background, texture: 'plain' }); local({ theme: 'custom' }); }}/>)}
        </div>
      </fieldset>
    </> : <>
      <p className="ws-note">Эти параметры меняют только ваше рабочее пространство на этом устройстве.</p>
      <Choice label="Цветовой режим" value={mine.theme} options={{ custom: 'Фон доски', system: 'Системный', light: 'Светлый', dark: 'Тёмный' }} onChange={theme => local({ theme })}/>
      <div className="ws-cols">
        {(Object.keys(personalChecks) as (keyof typeof personalChecks)[]).map(id =>
          <Toggle key={id} label={personalChecks[id]} checked={mine[id]} onChange={v => local({ [id]: v })}/>)}
        <Range label="Чувствительность масштаба" min={0.25} max={3} step={0.05} value={mine.zoomSensitivity} onChange={zoomSensitivity => local({ zoomSensitivity })}/>
        <Range label="Сглаживание" value={mine.smoothing} onChange={smoothing => local({ smoothing })}/>
      </div>
    </>}
  </Dialog>;
}
