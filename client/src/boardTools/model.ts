import type { BoardElement } from '../types';
import { bounds } from '../drawing/bounds';
import type { Widget } from '../../../server/src/socket/widgetSchema';
import type { Point } from '../utils/drawing';

export const formats = {
  free: { label: 'Произвольный', width: 0, height: 0 },
  '16:9': { label: '16:9', width: 1920, height: 1080 },
  '4:3': { label: '4:3', width: 1024, height: 768 },
  '1:1': { label: '1:1', width: 496, height: 496 },
  A4: { label: 'A4', width: 595, height: 842 },
};
export type FrameFormat = keyof typeof formats;
export function isFrame(el?: BoardElement) {
  return el?.widget?.kind === 'frame';
}
export function contents(items: Map<string, BoardElement>, selected: string[]) {
  const ids = new Set(selected);
  for (const el of items.values()) if (el.frameId && ids.has(el.frameId)) ids.add(el.id);
  return [...ids].flatMap((id) => items.get(id) ?? []);
}
export function frameAt(elements: Iterable<BoardElement>, point: Point) {
  return [...elements]
    .filter(
      (el) =>
        el.widget?.kind === 'frame' &&
        !el.widget.hidden &&
        !el.locked &&
        point.x >= el.x &&
        point.x <= el.x + (el.width ?? 0) &&
        point.y >= el.y &&
        point.y <= el.y + (el.height ?? 0)
    )
    .sort(
      (a, b) =>
        (a.zIndex ?? 5) - (b.zIndex ?? 5) ||
        (a.width ?? 0) * (a.height ?? 0) - (b.width ?? 0) * (b.height ?? 0)
    )[0];
}
export function updateContainer(el: BoardElement, elements: Map<string, BoardElement>) {
  if (el.widget?.kind === 'frame' || el.widget?.kind === 'connector') return el;
  const b = bounds(el);
  const frame = frameAt(elements.values(), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const board = frame?.widget?.kind === 'frame' && !frame.widget.hidden;
  let widget = el.widget;
  if (widget?.kind === 'task') {
    const column = kanbanDrop(el, elements);
    if (column) widget = { ...widget, ...column };
    else if (widget.kanban) widget = { ...widget, kanban: undefined };
  }
  return { ...el, widget, frameId: board ? frame.id : '' };
}
function kanbanDrop(el: BoardElement, elements: Map<string, BoardElement>) {
  const center = el.x + (el.width ?? 0) / 2,
    middle = el.y + (el.height ?? 0) / 2;
  for (const board of elements.values()) {
    const data = board.widget;
    if (data?.kind !== 'kanban' || !board.width || !board.height) continue;
    if (
      center < board.x ||
      middle < board.y ||
      center >= board.x + board.width ||
      middle >= board.y + board.height
    )
      continue;
    const column = Math.floor(((center - board.x) / board.width) * data.columns.length);
    return { kanban: board.id, status: data.columns[column] };
  }
}

export function shown(items: Map<string, BoardElement>) {
  return [...items.values()].filter((el) => {
    const f = el.frameId && items.get(el.frameId)?.widget;
    return !(f && f.kind === 'frame' && f.hidden);
  });
}
function anchor(el: BoardElement, toward: Point): Point {
  const box = bounds(el);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const dx = toward.x - x,
    dy = toward.y - y;
  const t = Math.max(
    Math.abs(dx) / (box.width / 2 || 1),
    Math.abs(dy) / (box.height / 2 || 1),
    0.00001
  );
  return { x: x + dx / t, y: y + dy / t };
}
export function connectorPoints(
  el: BoardElement,
  items: Map<string, BoardElement>
): [Point, Point] {
  const p = el.points ?? [0, 0, 180, 0],
    first = { x: el.x + p[0], y: el.y + p[1] },
    last = { x: el.x + p[2], y: el.y + p[3] };
  if (el.widget?.kind !== 'connector') return [first, last];
  const a = el.widget.start ? items.get(el.widget.start) : null,
    b = el.widget.end ? items.get(el.widget.end) : null;
  return [a ? anchor(a, b ?? last) : first, b ? anchor(b, a ?? first) : last];
}
export function normalizeLinks(
  widget: Widget | undefined,
  ids: Map<string, string>
): Widget | undefined {
  if (!widget) return widget;
  if (widget.kind === 'connector')
    return { ...widget, start: ids.get(widget.start ?? ''), end: ids.get(widget.end ?? '') };
  if (widget.kind === 'mind') return { ...widget, parent: ids.get(widget.parent ?? '') };
  if (widget.kind === 'task') return { ...widget, kanban: ids.get(widget.kanban ?? '') };
  return widget;
}

export const day = 86_400_000;
export function timelineScale(
  events: Extract<Widget, { kind: 'timeline' }>['events'],
  width: number
) {
  const dated = events.filter((event) => Number.isFinite(Date.parse(event.start)));
  const start = Math.min(...dated.map((event) => Date.parse(event.start)));
  const end = Math.max(
    start + day,
    ...dated.map((event) => Math.max(Date.parse(event.start), Date.parse(event.end) || 0))
  );
  const span = Math.max(1, width - 55);
  const x = (date: string) => 12 + ((Date.parse(date) - start) * span) / (end - start);
  return { dated, start, end, span, x };
}
