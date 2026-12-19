import { bounds } from '../drawing';
import { useSelectionPanel } from '../canvas/useSelectionPanel';
import { union } from '../canvas/edit';
import { TextControls } from './TextControls';
import { useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useBoardStore } from '../store/board';
import type { BoardElement, LineStyle } from '../types';
import { editable, type Commit } from '../canvas/edit';

export function PropertiesPanel({ commit, userId }: { commit: Commit; userId: string }) {
  const [opened, setOpened] = useState('');
  const ref = useRef<HTMLElement>(null);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const elements = useBoardStore((s) => s.elements);
  const editing = useBoardStore((s) => s.editingText);
  const items = selectedIds.flatMap((id) => elements.get(id) ?? []);
  const moving = useSelectionPanel(ref, items.length ? union(items.map(bounds)) : undefined);
  if (editing || !items.length || items.some((el) => !editable(el, userId) || el.locked))
    return null;
  if (items.length > 1)
    return (
      <aside
        ref={ref}
        className="widget-bar selection-bar"
        data-moving={moving}
        aria-label="Свойства группы"
      >
        <span>Выделено {items.length}</span>
        {items.some((el) => !el.widget && el.type !== 'image') && (
          <input
            type="color"
            aria-label="Цвет группы"
            title="Цвет группы"
            defaultValue="#302e2b"
            onChange={(event) =>
              commit({
                update: items
                  .filter((el) => !el.widget && el.type !== 'image')
                  .map((el) => ({ ...el, color: event.target.value })),
              })
            }
          />
        )}
      </aside>
    );
  const el = items[0];
  if (el.widget) return null;
  const open = opened === el.id;
  const setOpen = (show: boolean) => setOpened(show ? el.id : '');
  const text = el.type === 'text' || el.type === 'sticky';
  const apply = (patch: Partial<BoardElement>) => commit({ update: [{ ...el, ...patch }] });
  const number = (
    label: string,
    value: number,
    min: number,
    max: number,
    update: (value: number) => void,
    step = 1
  ) => (
    <label>
      {label}
      <input
        key={el.id + label + value}
        type="number"
        defaultValue={Math.round(value * 100) / 100}
        min={min}
        max={max}
        step={step}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (!e.target.value || !e.target.validity.valid) {
            e.target.value = String(value);
            return;
          }
          update(Number(e.target.value));
        }}
      />
    </label>
  );
  const color = (label: string, value: string, set: (color: string) => void) => (
    <label>
      {label}
      <input
        key={el.id + label + value}
        type="color"
        defaultValue={/^#[0-9a-f]{6}$/i.test(value) ? value : '#302e2b'}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  const fillable =
    ['shape', 'rect', 'ellipse', 'triangle', 'star', 'diamond', 'region', 'sticky'].includes(
      el.type,
    ) || el.type === 'compass';
  return (
    <aside ref={ref} className="widget-bar selection-bar" data-moving={moving}>
      {text ? (
        <>
          <TextControls el={el} onChange={(value) => commit({ update: [value] })} />
          <button onClick={() => useBoardStore.setState({ textRequest: el.id })}>
            Редактировать текст
          </button>
        </>
      ) : (
        el.type !== 'image' && color('Цвет контура', el.color, (v) => apply({ color: v }))
      )}
      {fillable && color('Цвет заливки', el.fill ?? '', (v) => apply({ fill: v }))}
      <button
        className="btn-secondary inspector-trigger"
        title="Свойства объекта"
        aria-label="Свойства объекта"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal size={17} /> <span>Свойства</span>
      </button>
      {open && (
        <div className="inspector-panel selection-details">
          <header>
            <strong>{el.type === 'compass' ? 'Циркуль' : 'Свойства объекта'}</strong>
            <button
              className="icon-btn"
              aria-label="Закрыть свойства"
              onClick={() => setOpen(false)}
            >
              <X size={17} />
            </button>
          </header>
          <div className="inspector-fields">
            {!text &&
              el.type !== 'image' &&
              el.type !== 'region' &&
              color('Контур', el.color, (v) => apply({ color: v }))}
            {!text && !['image', 'region'].includes(el.type) && (
              <>
                {number('Толщина, px', el.strokeWidth, 1, 200, (v) => apply({ strokeWidth: v }))}
                <label>
                  Стиль линии
                  <select
                    value={el.lineStyle ?? 'solid'}
                    onChange={(e) => apply({ lineStyle: e.target.value as LineStyle })}
                  >
                    <option value="solid">Сплошная</option>
                    <option value="dashed">Пунктир</option>
                    <option value="dotted">Точки</option>
                    <option value="wavy">Волнистая</option>
                  </select>
                </label>
              </>
            )}
            {fillable && (
              <>
                {color('Заливка', el.fill ?? '', (v) => apply({ fill: v }))}
                {number('Непрозрачность заливки, %', (el.fillOpacity ?? 1) * 100, 0, 100, (v) =>
                  apply({ fillOpacity: v / 100 })
                )}
                <button className="btn-secondary" onClick={() => apply({ fill: 'transparent' })}>
                  Убрать заливку
                </button>
              </>
            )}
            {number('Поворот, °', el.rotation ?? 0, -360, 360, (v) => apply({ rotation: v }), 0.01)}
            {number('Слой (1 сверху)', el.zIndex ?? 5, 1, 10, (v) => apply({ zIndex: v }), 0.1)}
            {number('Непрозрачность, %', (el.opacity ?? 1) * 100, 0, 100, (v) =>
              apply({ opacity: v / 100 })
            )}
            {el.shape === 'star' || el.shape === 'polygon'
              ? number(el.shape === 'star' ? 'Лучей' : 'Сторон', el.sides ?? 5, 3, 100, (v) =>
                  apply({ sides: v })
                )
              : null}
            {el.type === 'shape' && (
              <label className="inspector-toggle">
                <input
                  type="checkbox"
                  checked={el.hiddenEdges !== false}
                  onChange={(e) => apply({ hiddenEdges: e.target.checked })}
                />
                Невидимые рёбра
              </label>
            )}
            {el.type === 'compass' && (
              <>
                {number('Радиус', el.radius ?? 1, 1, 100000, (v) => apply({ radius: v }), 0.01)}
                {number(
                  'Диаметр',
                  (el.radius ?? 1) * 2,
                  2,
                  200000,
                  (v) => apply({ radius: v / 2 }),
                  0.01
                )}
                {number(
                  'Начальный угол',
                  el.startAngle ?? 0,
                  -360,
                  360,
                  (v) => apply({ startAngle: v }),
                  0.01
                )}
                {number(
                  'Конечный угол',
                  ((el.startAngle ?? 0) + (el.sweepAngle ?? 360) + 720) % 360,
                  -360,
                  360,
                  (v) => apply({ sweepAngle: (v - (el.startAngle ?? 0) + 720) % 360 || 360 }),
                  0.01
                )}
                {number(
                  'Раскрытие',
                  el.sweepAngle ?? 360,
                  1,
                  360,
                  (v) => apply({ sweepAngle: v }),
                  0.01
                )}
                <div className="compass-presets">
                  {[360, 180, 90].map((a) => (
                    <button
                      key={a}
                      className="btn-secondary"
                      onClick={() => apply({ sweepAngle: a })}
                    >
                      {a}°
                    </button>
                  ))}
                </div>
                {(
                  [
                    ['sector', 'Сектор'],
                    ['showCenter', 'Центр'],
                    ['showRadii', 'Радиусы'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inspector-toggle">
                    <input
                      type="checkbox"
                      checked={!!el[key]}
                      onChange={(e) => apply({ [key]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
