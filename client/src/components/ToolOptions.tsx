import { useState } from 'react';
import { Ban, Check, Palette } from 'lucide-react';
import { shapes } from '../drawing';
import type { BoardElement, LineStyle } from '../types';
import { useBoardStore } from '../store/board';
import { brushes, StrokeSample } from './ToolCatalog';

const colors = ['#302e2b','#bf4138','#dc7624','#f8ca44','#408553','#3375ba','#734ba8','#b83b74','#926740','#ffffff'];
const styles: {id: LineStyle; name: string; dash?: string}[] = [
  { id: 'solid', name: 'Сплошная' }, { id: 'dashed', name: 'Пунктир', dash: '6 5' },
  { id: 'dotted', name: 'Точки', dash: '.3 5' }, { id: 'wavy', name: 'Волнистая' },
];

export function ColorPalette({ color, label, onChange, allowEmpty = false }: {
  color: string; label: string; onChange: (value: string) => void; allowEmpty?: boolean;
}) {
  const valid = /^#[a-f0-9]{6}$/i.test(color);
  return <section className="tool-section">
    <h3>{label}</h3>
    <div className="ink-colors">
      {colors.map(c => <button key={c} title={c} aria-label={`${label} ${c}`}
        onClick={() => onChange(c)} aria-pressed={color.toLowerCase() === c}>
        <span style={{backgroundColor:c, color: c === '#ffffff' || c === '#f8ca44' ? '#302e2b' : '#fff'}}>
          {color.toLowerCase() === c && <Check size={16}/>}
        </span>
      </button>)}
      <label className="custom-ink" title="Свой цвет">
        <Palette size={22} style={{color: valid && !colors.includes(color) ? color : undefined}}/>
        <input type="color" value={valid ? color : '#302e2b'} onChange={e => onChange(e.target.value)} aria-label={`${label}, свой цвет`}/>
      </label>
      {allowEmpty && <button title="Без заливки" aria-label="Без заливки" aria-pressed={!valid} onClick={() => onChange('transparent')}><Ban size={20}/></button>}
    </div>
  </section>;
}

interface QuantityProps {
  min: number; max: number; value: number; onChange: (value: number) => void; label: string;
}

export function Quantity({ min, max, value, onChange, label }: QuantityProps) {
  const [draft, setDraft] = useState<string>();
  return <input type="number" inputMode="numeric" min={min} max={max} step={1} value={draft ?? value}
    aria-label={label} onFocus={e => e.currentTarget.select()}
    onChange={e => {
      const n = e.currentTarget.valueAsNumber;
      setDraft(e.target.value);
      if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
    }}
    onBlur={e => {
      const n = e.currentTarget.valueAsNumber;
      if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n))));
      setDraft(undefined);
    }}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

export function Thickness({ value, min, max, onChange }: Omit<QuantityProps, 'label'>) {
  return <div className="tool-width">
    <label className="width-track">
      <input type="range" min={min} max={max} value={value} onChange={e => onChange(e.currentTarget.valueAsNumber)}
        aria-label="Толщина" aria-valuetext={`${value} пикселей`}/>
      <span>Толщина</span>
    </label>
    <div><Quantity min={min} max={max} value={value} onChange={onChange} label="Толщина в пикселях"/>пкс</div>
  </div>;
}

function Ratio({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label className="tool-ratio">
    <span>{label}</span><output>{Math.round(value * 100)}%</output>
    <input type="range" aria-label={label} min={0} max={100} value={Math.round(value * 100)} onChange={e => onChange(e.currentTarget.valueAsNumber / 100)}/>
  </label>;
}

export function LineStyles({ value, onChange, wave = true }: {
  value: LineStyle; onChange: (style: LineStyle) => void; wave?: boolean;
}) {
  return <div className="line-styles">
    {styles.filter(item => wave || item.id !== 'wavy').map(({ id, name, dash }) =>
      <button key={id} title={name} aria-label={name} aria-pressed={id === value} onClick={() => onChange(id)}>
        <svg width="37" height="24" viewBox="0 0 37 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
          <path d={id === 'wavy' ? 'M2 12q4-11 8 0t8 0t8 0t8 0' : 'M3 12H34'} strokeDasharray={dash}/>
        </svg>
      </button>)}
  </div>;
}

export function ToolOptions() {
  const tool = useBoardStore(s => s.tool);
  const options = useBoardStore(s => s.options);
  const setOptions = useBoardStore(s => s.setOptions);
  const color = useBoardStore(s => s.color);
  const fill = useBoardStore(s => s.fillColor);
  const strokeWidth = useBoardStore(s => s.strokeWidth);
  const lineStyle = useBoardStore(s => s.lineStyle);
  const fontSize = useBoardStore(s => s.fontSize);
  const fontFamily = useBoardStore(s => s.fontFamily);
  const { setColor, setFillColor, setStrokeWidth, setLineStyle, setFontSize, setFontFamily } = useBoardStore.getState();
  const { opacity, fillOpacity, smoothing, pressureSensitivity, lineCap, shape, brush } = options;
  const category = shapes.find(item => item.id === shape)?.category;
  const closed = tool === 'compass' || (category !== 'Линии и кривые' && shape !== 'braces');
  const geometry = tool === 'shape' || tool === 'compass';
  const range = tool === 'pen' ? brushes[brush] : tool === 'eraser' ? {min: 2, max: 200} : {min: 1, max: 50};
  const preview: Partial<BoardElement> = { color, opacity, lineCap, lineStyle, smoothing, pressureSensitivity, strokeWidth };

  return <div className="tool-options">
    {(tool === 'pen' || tool === 'eraser' || geometry) && <section className="tool-section">
      <div className="stroke-preview">
        {tool === 'eraser' ? <div className="eraser-preview" style={{width: strokeWidth, height: strokeWidth}}/>
          : tool === 'pen' ? <StrokeSample brush={brush} settings={preview}/>
          : <div style={{ backgroundColor: color, opacity, height: strokeWidth }} />}
      </div>
      <Thickness min={range.min} max={range.max} value={strokeWidth} onChange={setStrokeWidth}/>
    </section>}
    {tool !== 'eraser' && <ColorPalette label={geometry ? 'Цвет контура' : tool === 'bucket' ? 'Цвет заливки' : 'Цвет'}
      color={color} onChange={setColor} />}
    {tool === 'bucket' && <section className="tool-section">
      <Ratio label="Непрозрачность заливки" value={fillOpacity} onChange={v => setOptions({fillOpacity:v})}/>
      <button className="btn-secondary" aria-pressed={!fillOpacity} onClick={() => setOptions({fillOpacity: fillOpacity ? 0 : 1})}>
        <Ban size={16}/>{fillOpacity ? 'Убрать заливку' : 'Вернуть заливку'}
      </button>
      <label className="tool-ratio"><span>Допуск разрывов</span><output>{options.tolerance} пкс</output>
        <input type="range" min={0} max={16} value={options.tolerance} onChange={e => setOptions({tolerance:e.currentTarget.valueAsNumber})}/>
      </label>
    </section>}
    {tool === 'text' && <section className="tool-section">
      <label className="tool-row">Шрифт<select value={fontFamily} onChange={e => setFontFamily(e.target.value)}>
        {['Arial','Times New Roman','Courier New','Georgia','Verdana'].map(font => <option key={font}>{font}</option>)}
      </select></label>
      <div className="tool-row">Размер текста<Quantity min={8} max={256} label="Размер текста" value={fontSize} onChange={setFontSize}/></div>
    </section>}
    {(tool === 'pen' || geometry) && <section className="tool-section">
      <Ratio label="Непрозрачность" value={opacity} onChange={v => setOptions({opacity:v})}/>
      {!(tool === 'pen' && ['brush', 'calligraphy'].includes(brush)) && <>
        <h3>Стиль линии</h3>
        <LineStyles value={lineStyle} onChange={setLineStyle} wave={tool === 'pen' || (tool === 'shape' && shape === 'line')}/>
      </>}
    </section>}
    {tool === 'pen' && <section className="tool-section">
      <Ratio label="Сглаживание" value={smoothing} onChange={v => setOptions({smoothing:v})}/>
      {(brush === 'brush' || brush === 'calligraphy') &&
        <Ratio label="Чувствительность к нажиму" value={pressureSensitivity} onChange={v => setOptions({pressureSensitivity:v})}/>}
      <label className="tool-row">Концы линии
        <select value={lineCap} onChange={e => setOptions({lineCap:e.target.value as typeof lineCap})}>
          <option value="round">Круглые</option><option value="square">Квадратные</option><option value="butt">Плоские</option>
        </select>
      </label>
    </section>}
    {tool === 'shape' && (shape === 'star' || shape === 'polygon') && <div className="tool-row">
      {shape === 'star' ? 'Лучи звезды' : 'Число сторон'}
      <Quantity label={shape === 'star' ? 'Лучи звезды' : 'Число сторон'} min={3} max={100} value={options.sides} onChange={sides => setOptions({sides})}/>
    </div>}
    {tool === 'shape' && category === 'Объёмные тела' && <label className="tool-row">
      Скрытые рёбра<input type="checkbox" checked={options.hiddenEdges} onChange={e => setOptions({hiddenEdges:e.target.checked})}/>
    </label>}
    {geometry && closed && <>
      <ColorPalette label="Заливка" color={fill} onChange={setFillColor} allowEmpty/>
      {fill !== 'transparent' && <Ratio label="Непрозрачность заливки" value={fillOpacity} onChange={v => setOptions({fillOpacity:v})}/>}
    </>}
  </div>;
}
