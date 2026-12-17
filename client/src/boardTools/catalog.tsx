import { readPreference } from '../utils/preferences';
import { useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  CheckSquare,
  Code,
  Columns3,
  Dices,
  FileText,
  Frame,
  Link,
  Network,
  Pin,
  PinOff,
  RotateCw,
  Shapes,
  Table2,
  GalleryHorizontalEnd,
} from 'lucide-react';
import type { Widget } from '../../../server/src/socket/widgetSchema';
import { formats, type FrameFormat } from './model';
import { state, type Commit } from '../canvas/edit';
import { baseElement } from '../canvas/transform';
import { world } from '../canvas/render';

export const toolCatalog = [
  ['connector', 'Соединительные линии', ArrowRight],
  ['document', 'Документ', FileText],
  ['mind', 'Интеллект-карта', Network],
  ['task', 'Карточка задачи', CheckSquare],
  ['kanban', 'Канбан', Columns3],
  ['timeline', 'Таймлайн', CalendarRange],
  ['table', 'Таблица', Table2],
  ['code', 'Блок кода', Code],
  ['embed', 'Встроить код iFrame', Link],
  ['flip', 'Флип-карточка', GalleryHorizontalEnd],
  ['dice', 'Кубик', Dices],
  ['wheel', 'Колесо фортуны', RotateCw],
  ['icon', 'Иконки', Shapes],
] as const;
export type WidgetTool = (typeof toolCatalog)[number][0];
export const toolNames = Object.fromEntries(toolCatalog.map(([id, n]) => [id, n])) as Record<
  WidgetTool,
  string
>;
export function createWidget(
  kind: WidgetTool,
  user: string,
  commit: Commit,
  params?: Partial<Widget>
) {
  const s = state(),
    p = world({ x: innerWidth * 0.45, y: innerHeight * 0.34 }, s.viewport);
  const title = toolNames[kind];
  const defaults: Record<WidgetTool, Widget> = {
    connector: { kind: 'connector', direction: 'end' },
    document: { kind: 'document', title, body: '# Заголовок\nАбзац\n- Пункт списка\n- [ ] Задача' },
    mind: { kind: 'mind', title: 'Главная идея' },
    task: {
      kind: 'task',
      title: 'Новая задача',
      body: '',
      status: 'К выполнению',
      assignee: '',
      due: '',
    },
    kanban: { kind: 'kanban', title, columns: ['К выполнению', 'В работе', 'Готово'] },
    timeline: { kind: 'timeline', title, events: [] },
    table: {
      kind: 'table',
      title,
      cells: [
        ['Колонка 1', 'Колонка 2'],
        ['', ''],
        ['', ''],
      ],
    },
    code: { kind: 'code', title, language: 'javascript', body: 'const message = "Привет";' },
    embed: { kind: 'embed', title: 'Встраивание', url: '' },
    flip: {
      kind: 'flip',
      title,
      front: 'Лицевая сторона',
      back: 'Обратная сторона',
      flipped: false,
    },
    dice: { kind: 'dice', sides: 6, result: 1, rolledAt: 0 },
    wheel: {
      kind: 'wheel',
      choices: ['Первый вариант', 'Второй вариант', 'Третий вариант'],
      result: -1,
      rolledAt: 0,
    },
    icon: { kind: 'icon', icon: 'star' },
  };
  const dimensions: Partial<Record<WidgetTool, [number, number]>> = {
    mind: [190, 48],
    kanban: [720, 440],
    timeline: [560, 300],
    dice: [104, 104],
    wheel: [248, 248],
    icon: [72, 72],
    connector: [180, 1],
  };
  const [width, height] = dimensions[kind] ?? [320, 184];
  const element = {
    ...baseElement(p, user, 'widget'),
    widget: { ...defaults[kind], ...params } as Widget,
    width,
    height,
    fill: '#fffdfb',
    points: kind === 'connector' ? [0, 0, width, 0] : undefined,
  };
  if (!commit({ add: [element] })) return;
  s.setTool('select');
  s.setSelected(element.id);
  return element;
}
export function framesMenu(pick: (format: FrameFormat) => void) {
  return (
    <div className="frame-options">
      {Object.entries(formats).map(([id, f]) => (
        <button key={id} onClick={() => pick(id as FrameFormat)}>
          <Frame size={18} />
          <span>{f.label}</span>
          <small>{f.width ? f.width + ' × ' + f.height : 'Перетаскивание'}</small>
        </button>
      ))}
    </div>
  );
}

export const toolDragType = 'application/x-vinee-tool';
const defaults = toolCatalog.map(([id]) => id);
function layout(key: string, fallback: WidgetTool[]) {
  try {
    const values = JSON.parse(readPreference(key) ?? 'null');
    if (Array.isArray(values))
      return [...new Set(values.filter((x) => defaults.includes(x)))] as WidgetTool[];
  } catch {}
  return fallback;
}
export function useToolsLayout(user: string) {
  const key = 'vinee:tools:' + user;
  const [custom, setOrder] = useState(() => layout(key, [])),
    [pinned, setPinned] = useState(() => layout(key + ':pinned', []));
  const order = [...custom, ...defaults.filter((id) => !custom.includes(id))];
  const change = (ids: WidgetTool[]) => {
    setOrder(ids);
    localStorage.setItem(key, JSON.stringify(ids));
  };
  const pin = (id: WidgetTool) => {
    const next = pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id];
    setPinned(next);
    localStorage.setItem(key + ':pinned', JSON.stringify(next));
  };
  return { order, pinned, change, pin };
}
export function ToolTiles({
  layout,
  pick,
}: {
  layout: ReturnType<typeof useToolsLayout>;
  pick: (id: WidgetTool) => void;
}) {
  return (
    <>
      <div className="tool-tiles">
        {layout.order.map((id) => {
          const [, label, Icon] = toolCatalog.find(([key]) => key === id)!;
          const pinned = layout.pinned.includes(id);
          return (
            <div
              key={id}
              draggable
              onDragStart={(e) => e.dataTransfer.setData(toolDragType, id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = e.dataTransfer.getData(toolDragType) as WidgetTool;
                if (!layout.order.includes(from) || from === id) return;
                const to = layout.order.indexOf(id),
                  order = layout.order.filter((x) => x !== from);
                order.splice(to, 0, from);
                layout.change(order);
              }}
            >
              <button onClick={() => pick(id)}>
                <Icon />
                <span>{label}</span>
              </button>
              <button
                className="tile-pin"
                title={pinned ? 'Открепить' : 'Закрепить'}
                aria-label={(pinned ? 'Открепить ' : 'Закрепить ') + label}
                onClick={() => layout.pin(id)}
              >
                {pinned ? <PinOff size={14} /> : <Pin size={14} />}
              </button>
            </div>
          );
        })}
      </div>
      <p className="toolbar-note">Перетащите инструменты, чтобы упорядочить или закрепить их</p>
    </>
  );
}
