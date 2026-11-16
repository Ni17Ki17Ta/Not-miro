import type { BoardElement } from '../types';
import { elementBounds, translateElement, type Point } from './drawing';
export const CLIPBOARD_PREFIX = 'NOT_MIRO_ELEMENTS_V1\n';
const types = new Set(['pen', 'rect', 'ellipse', 'triangle', 'star', 'diamond', 'line', 'polyline', 'text', 'image']);
const numeric = ['x', 'y', 'width', 'height', 'radius', 'strokeWidth', 'fontSize', 'zIndex'];
const fields = ['type', ...numeric, 'points', 'text', 'fontFamily', 'color', 'fill', 'lineStyle', 'imageUrl'];
export function encodeSelection(elements: BoardElement[]): string {
  return CLIPBOARD_PREFIX + JSON.stringify(elements.map(el => Object.fromEntries(fields.filter(k => el[k as keyof BoardElement] !== undefined).map(k => [k, el[k as keyof BoardElement]]))));
}
export function decodeSelection(text: string): BoardElement[] | null {
  if (!text.startsWith(CLIPBOARD_PREFIX)) return null;
  if (text.length > 4_000_000) throw new Error('Слишком большой фрагмент');
  const value: unknown = JSON.parse(text.slice(CLIPBOARD_PREFIX.length));
  if (!Array.isArray(value) || !value.length || value.length > 100) throw new Error('Можно вставить от 1 до 100 объектов');
  return value.map(el => {
    if (!el || typeof el !== 'object' || !types.has(el.type) || !Number.isFinite(el.x) || !Number.isFinite(el.y)
      || typeof el.color !== 'string' || typeof el.strokeWidth !== 'number' || el.strokeWidth < 0 || el.strokeWidth > 1000
      || (el.fontSize !== undefined && (el.fontSize < 1 || el.fontSize > 10000)) || (el.zIndex !== undefined && (el.zIndex < 1 || el.zIndex > 10))
      || (el.type === 'image' && (!el.imageUrl || el.imageUrl.length > 2 * 1024 * 1024))
      || numeric.some(k => el[k] !== undefined && (typeof el[k] !== 'number' || !Number.isFinite(el[k]) || Math.abs(el[k]) > 10_000_000))
      || (el.points !== undefined && (!Array.isArray(el.points) || el.points.length > 100_000 || el.points.length % 2 || el.points.some((n: unknown) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 10_000_000)))
      || ['text','fontFamily','color','fill','lineStyle','imageUrl'].some(k => el[k] !== undefined && typeof el[k] !== 'string')
      || (el.text?.length ?? 0) > 20_000 || (el.imageUrl && !/^data:image\/(png|jpeg|webp|gif);base64,/.test(el.imageUrl))) throw new Error('Некорректный фрагмент доски');
    return Object.fromEntries(fields.filter(k => el[k] !== undefined).map(k => [k, el[k]])) as unknown as BoardElement;
  });
}
export function cloneSelection(elements: BoardElement[], userId: string, offset: Point, id: () => string = () => crypto.randomUUID()): BoardElement[] {
  return elements.map(el => ({ ...translateElement(el, offset.x, offset.y), points: el.points?.slice(), id: id(), createdBy: userId, version: 1, updatedAt: Date.now() }));
}
export function selectionCenter(elements: BoardElement[]): Point {
  const bounds = elements.map(elementBounds);
  return { x: (Math.min(...bounds.map(b => b.x)) + Math.max(...bounds.map(b => b.x + b.width))) / 2,
    y: (Math.min(...bounds.map(b => b.y)) + Math.max(...bounds.map(b => b.y + b.height))) / 2 };
}
