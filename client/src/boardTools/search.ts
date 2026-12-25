import type { BoardElement } from '../types';
import type { FlipSide } from '../../../server/src/socket/widgetSchema';
import { shapes } from '../drawing/shapes';
import { toolNames } from './catalog';
import { shown } from './model';

const normalize = (text: string) =>
  text
    .toLocaleLowerCase('ru')
    .replace(/ё/g, 'е')
    .replace(/[\u2010-\u2015-]/g, ' ');

export function objectType(el: BoardElement): string {
  const widget = el.widget;
  if (widget?.kind === 'flip') return 'Флип-карточка';
  if (widget?.kind === 'mind') return 'Узел интеллект-карты';
  if (widget?.kind === 'file') return 'Файл';
  if (widget) return toolNames[widget.kind as keyof typeof toolNames] ?? 'Объект';
  if (el.type === 'text') return 'Текст';
  if (el.type === 'sticky') return 'Заметка';
  if (el.type === 'image') return 'Изображение';
  if (el.type === 'shape' && el.shape)
    return shapes.find((shape) => shape.id === el.shape)?.name ?? 'Фигура';
  return (
    (
      { pen: 'Рисунок', line: 'Линия', polyline: 'Кривая', arrow: 'Стрелка' } as Record<
        string,
        string
      >
    )[el.type] ?? 'Фигура'
  );
}

export function objectLabel(el: BoardElement) {
  const title = el.widget && 'title' in el.widget ? el.widget.title : el.text;
  return title?.trim().replace(/\s+/g, ' ').slice(0, 100) || objectType(el);
}

export function visibleObjects(elements: Map<string, BoardElement>) {
  return shown(elements).filter((el) => !(el.widget?.kind === 'frame' && el.widget.hidden));
}

export type SearchResult = {
  id: string;
  type: string;
  snippet: string;
  side?: FlipSide;
  note?: true;
};

function snippet(text: string, query: string) {
  const line = text.trim().replace(/\s+/g, ' ');
  const at = normalize(line).indexOf(query);
  const start = Math.max(0, at - 24);
  const end = Math.min(line.length, start + Math.max(80, query.length + 36));
  return (start ? '…' : '') + line.slice(start, end) + (end < line.length ? '…' : '');
}

export function searchObjects(elements: Map<string, BoardElement>, note: string, input: string) {
  const query = normalize(input.trim()).replace(/\s+/g, ' ').trim();
  if (!query) return [];
  const matches = (value: string) => normalize(value).replace(/\s+/g, ' ').includes(query);
  const results: SearchResult[] = [];
  if (note.trim() && (matches(note) || matches('Заметка доски')))
    results.push({ id: 'note', note: true, type: 'Заметка доски', snippet: snippet(note, query) });
  for (const el of visibleObjects(elements)) {
    const type = objectType(el),
      widget = el.widget;
    if (widget?.kind === 'flip') {
      const sides = (['front', 'back'] as const).filter((side) => matches(widget[side]));
      if (sides.length) {
        for (const side of sides)
          results.push({ id: el.id, type, side, snippet: snippet(widget[side], query) });
      } else if (matches(type) || matches(widget.title)) {
        results.push({ id: el.id, type, snippet: widget.title || type });
      }
      continue;
    }
    const fields = widget
      ? [
          'title' in widget ? widget.title : '',
          'body' in widget && widget.kind !== 'code' ? widget.body : '',
        ]
      : [el.text ?? ''];
    const hit = fields.find(matches);
    if (hit !== undefined || matches(type) || (widget?.kind === 'file' && matches(widget.mime))) {
      const description =
        widget?.kind === 'file' ? widget.title : snippet(hit || objectLabel(el), query);
      results.push({ id: el.id, type, snippet: description });
    }
  }
  return results;
}
