import { readPreference } from '../utils/preferences';
import { useState } from 'react';
import { Brush as BrushIcon, Eraser, Highlighter, Pen, Pencil, PenTool, Search, Shrink, BrushCleaning } from 'lucide-react';
import { paths, shapes } from '../drawing';
import type { BoardElement, Brush } from '../types';
import { useBoardStore } from '../store/board';

export const brushes = {
  pen: { label: 'Ручка', icon: Pen, width: 3, min: 1, max: 50 },
  pencil: { label: 'Карандаш', icon: Pencil, width: 4, min: 1, max: 30 },
  felt: { label: 'Фломастер', icon: BrushCleaning, width: 8, min: 2, max: 80 },
  marker: { label: 'Текстовый маркер', icon: Highlighter, width: 16, min: 5, max: 120 },
  brush: { label: 'Кисть', icon: BrushIcon, width: 13, min: 1, max: 80 },
  calligraphy: { label: 'Каллиграфическое перо', icon: PenTool, width: 12, min: 1, max: 50 },
} as const;

const sample: BoardElement = {
  id: 'preview', type: 'shape', x: 0, y: 0, width: 100, height: 100, color: 'currentColor',
  strokeWidth: 6, zIndex: 5, createdBy: '', version: 1, updatedAt: 0,
};

function VectorSample({ element }: { element: BoardElement }) {
  return <g opacity={element.opacity}>
    {paths(element).map(({ d, stroke, fill, strokeWidth, dash, opacity, lineCap }, i) =>
      <path key={i} d={d} fill={fill ?? 'none'} stroke={stroke} strokeWidth={strokeWidth}
        strokeLinecap={lineCap} strokeLinejoin="round" strokeDasharray={dash?.join(' ')} opacity={opacity}/>)}
  </g>;
}

export function ShapeIcon({ id }: { id: string }) {
  const narrow = ['rect','rounded','ellipse','triangle','semicircle','process','start','document','cuboid'].includes(id);
  return <svg width="23" height="23" viewBox={narrow ? '-10 -25 120 120' : '-10 -10 120 120'} aria-hidden="true">
    <VectorSample element={{ ...sample, shape: id, height: narrow ? 70 : 100, sides: id === 'polygon' ? 11 : 5 }}/>
  </svg>;
}

const strokePoints = Array.from({length: 37}, (_, i) => [12 + i * 3, 21 + 9 * Math.cos(i * .25)]).flat();
const samplePressures = Array.from({length: 37}, (_, i) => .48 + .42 * Math.sin(i / 4));

export function StrokeSample({ brush, settings }: { brush: Brush; settings?: Partial<BoardElement> }) {
  const element: BoardElement = {
    ...sample, type: 'pen', points: strokePoints, pressures: samplePressures, brush,
    strokeWidth: brushes[brush].width, lineCap: brush === 'marker' ? 'square' : 'round', ...settings,
  };
  const extent = Math.max(22, element.strokeWidth * .72 + 12);
  return <svg className="stroke-sample" viewBox={`0 ${21 - extent} 132 ${extent * 2}`} aria-hidden="true">
    <VectorSample element={element} />
  </svg>;
}

export function BrushCatalog({ done }: { done: () => void }) {
  const brush = useBoardStore(s => s.options.brush);
  const setOptions = useBoardStore(s => s.setOptions);
  return <div className="brush-list">{(Object.keys(brushes) as Brush[]).map(id => {
    const { label, icon: Icon } = brushes[id];
    return <button key={id} aria-pressed={brush === id} onClick={() => { setOptions({ brush: id }); done(); }}>
      <Icon size={18}/><span>{label}</span><StrokeSample brush={id}/>
    </button>;
  })}</div>;
}

export function EraserCatalog({ done }: { done: () => void }) {
  const mode = useBoardStore(s => s.options.eraserMode);
  const setOptions = useBoardStore(s => s.setOptions);
  return <div className="eraser-list">
    <button aria-pressed={mode === 'object'} onClick={() => { setOptions({ eraserMode: 'object' }); done(); }}>
      <Eraser size={20}/>Объект целиком
    </button>
    <button aria-pressed={mode === 'partial'} onClick={() => { setOptions({ eraserMode: 'partial' }); done(); }}>
      <Shrink size={20}/>Частичное стирание
    </button>
  </div>;
}

const recentKey = 'vinee:recent-shapes';
const categories = [...new Set(shapes.map(item => item.category))];

function recentShapes() {
  try {
    const ids: unknown = JSON.parse(readPreference(recentKey) ?? '[]');
    return Array.isArray(ids) ? ids.flatMap(id => shapes.filter(item => item.id === id)).slice(0, 6) : [];
  } catch { return []; }
}

export function ShapeCatalog({ done }: { done: () => void }) {
  const [query, setQuery] = useState('');
  const [recent] = useState(recentShapes);
  const shape = useBoardStore(s => s.options.shape);
  const setOptions = useBoardStore(s => s.setOptions);
  const needle = query.trim().toLowerCase().replaceAll('ё', 'е');
  const results = shapes.filter(({ name }) => name.toLowerCase().replaceAll('ё', 'е').includes(needle));
  const choose = (id: string) => {
    setOptions({ shape: id });
    const ids = [id, ...recent.map(item => item.id).filter(value => value !== id)].slice(0, 6);
    try { localStorage.setItem(recentKey, JSON.stringify(ids)); } catch { /* Storage is optional. */ }
    done();
  };
  function group(label: string, items: typeof shapes) {
    if (!items.length) return null;
    return <section key={label} className="shape-group">
      <h3>{label}</h3>
      <div>{items.map(({ id, name }) => <button key={id} aria-label={name} title={name}
        aria-pressed={shape === id} onClick={() => choose(id)}><ShapeIcon id={id}/></button>)}</div>
    </section>;
  }
  return <>
    <label className="shape-search">
      <Search size={17}/><input type="search" aria-label="Поиск фигур" placeholder="Поиск фигур" value={query} onChange={e => setQuery(e.target.value)}/>
    </label>
    {!needle && group('Недавние', recent)}
    {categories.map(category => group(category, results.filter(item => item.category === category)))}
    {!results.length && <p className="toolbar-note">Фигур с таким названием нет</p>}
  </>;
}
