import { normalizeLinks } from '../boardTools/model';
import type { BoardElement } from '../types';
import { bounds } from '../drawing/bounds';
import { elementBounds, translateElement, type Point } from './drawing';
import { validateElements } from './validation';

export const CLIPBOARD_PREFIX = 'VINEE_ELEMENTS_V1\n';
const previousPrefix = 'NOT_MIRO_ELEMENTS_V1\n';
export function encodeSelection(elements: BoardElement[]): string {
  const ids = new Map(elements.map((el, index) => [el.id, String(index)]));
  const content = elements.map(({ id, createdBy, version, updatedAt, ...el }) => ({
    ...el,
    frameId: ids.get(el.frameId ?? ''),
    widget: normalizeLinks(el.widget, ids),
  }));
  return CLIPBOARD_PREFIX + JSON.stringify(content);
}
export function decodeSelection(text: string): BoardElement[] | null {
  const prefix = [CLIPBOARD_PREFIX, previousPrefix].find((candidate) => text.startsWith(candidate));
  if (!prefix) return null;
  if (text.length > 4_000_000) throw new Error('Слишком большой фрагмент');
  const data: unknown = JSON.parse(text.slice(prefix.length));
  if (!Array.isArray(data) || !data.length || data.length > 100)
    throw new Error('Можно вставить от 1 до 100 объектов');
  const parsed = validateElements(
    data.map((el, index) => ({ ...el, id: String(index), createdBy: '', version: 1, updatedAt: 0 }))
  );
  const linked = parsed.some(
    (el) =>
      el.frameId ||
      el.widget?.kind === 'connector' ||
      el.widget?.kind === 'mind' ||
      el.widget?.kind === 'task'
  );
  return linked
    ? parsed
    : parsed.map(({ id, createdBy, version, updatedAt, ...el }) => el as BoardElement);
}
export function cloneSelection(
  elements: BoardElement[],
  userId: string,
  offset: Point,
  id: () => string = () => crypto.randomUUID()
): BoardElement[] {
  const groups = new Map<string, string>();
  const ids = new Map(elements.filter((el) => el.id).map((el) => [el.id, id()]));
  return elements.map((el) => {
    if (el.groupId && !groups.has(el.groupId)) groups.set(el.groupId, id());
    return {
      ...translateElement(el, offset.x, offset.y),
      groupId: groups.get(el.groupId ?? ''),
      points: el.points?.slice(),
      id: ids.get(el.id) ?? id(),
      frameId: ids.get(el.frameId ?? ''),
      widget: normalizeLinks(el.widget, ids),
      createdBy: userId,
      version: 1,
      updatedAt: Date.now(),
    };
  });
}
export function selectionCenter(elements: BoardElement[]): Point {
  const boxes = elements.map((el) =>
    el.rotation || el.type === 'compass' ? bounds(el) : elementBounds(el)
  );
  return {
    x: (Math.min(...boxes.map((b) => b.x)) + Math.max(...boxes.map((b) => b.x + b.width))) / 2,
    y: (Math.min(...boxes.map((b) => b.y)) + Math.max(...boxes.map((b) => b.y + b.height))) / 2,
  };
}
