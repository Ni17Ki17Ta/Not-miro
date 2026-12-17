import type { BoardElement as El } from '../types';
import { bounds, aspect } from '../drawing';
import { dragBounds, type Point } from '../utils/drawing';
import { state } from './edit';
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const angle = (a: Point, b: Point, snap = false) => {
  const raw = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return ((snap ? Math.round(raw / 15) * 15 : raw) + 360) % 360;
};
export const sweep = (start: number, end: number) => (end - start + 720) % 360 || 360;
export function polar(center: Point, r: number, a: number) {
  return {
    x: center.x + r * Math.cos((a * Math.PI) / 180),
    y: center.y + r * Math.sin((a * Math.PI) / 180),
  };
}
export function handles(items: El[], scale: number): Record<string, Point> {
  if (items.length !== 1 || items[0].locked) return {};
  const e = items[0];
  if (e.type === 'compass') {
    const a = e.startAngle ?? 0,
      b = a + (e.sweepAngle ?? 360),
      r = e.radius ?? 0;
    const endAngle = Math.abs(b - a) >= 359.99 ? b - 15 : b;
    return {
      center: e,
      start: polar(e, r, a),
      end: polar(e, r, endAngle),
      radius: polar(e, r, a + (b - a) * 0.5),
    };
  }
  const b = bounds(e);
  return {
    resize: { x: b.x + b.width, y: b.y + b.height },
    rotate: { x: b.x + b.width / 2, y: b.y - 26 / scale },
  };
}
export function transform(e: El, handle: string, p: Point, from: Point, shift: boolean): El {
  if (e.type === 'compass') {
    const a = angle(e, p, shift),
      start = e.startAngle ?? 0;
    if (handle === 'center') return { ...e, x: e.x + p.x - from.x, y: e.y + p.y - from.y };
    if (handle === 'radius') return { ...e, radius: Math.max(1, distance(e, p)) };
    if (handle === 'start')
      return { ...e, startAngle: a, sweepAngle: sweep(a, start + (e.sweepAngle ?? 360)) };
    return { ...e, sweepAngle: sweep(start, a) };
  }
  if (handle === 'rotate') {
    const box = bounds(e),
      c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    let delta = angle(c, p) - angle(c, from);
    if (shift) delta = Math.round(delta / 15) * 15;
    return {
      ...e,
      ...polar(c, distance(e, c), angle(c, e) + delta),
      rotation: ((e.rotation ?? 0) + delta + 360) % 360,
    };
  }
  const b = bounds(e);
  let sx = Math.max(0.02, 1 + (p.x - from.x) / Math.max(b.width, 5)),
    sy = Math.max(0.02, 1 + (p.y - from.y) / Math.max(b.height, 5));
  if (shift || e.rotation || e.type === 'region' || (e.shape && aspect(e.shape, e.sides)))
    sx = sy = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
  const scalePoints = (pts: number[]) => pts.map((v, i) => v * (i % 2 ? sy : sx));
  const result = {
    ...e,
    masks: e.masks?.map((m) => ({
      points: scalePoints(m.points),
      radius: m.radius * Math.sqrt(sx * sy),
    })),
  };
  if (e.points?.length) return { ...result, points: scalePoints(e.points) };
  if (e.type === 'region')
    result.regionPath = e.regionPath?.replace(/-?\d+(?:\.\d+)?/g, (n) =>
      String(Math.round(Number(n) * sx * 1000) / 1000)
    );
  const diameter = e.type === 'ellipse' && e.radius ? 2 * e.radius : 0;
  return {
    ...result,
    width: (e.width || diameter || b.width) * sx,
    height: (e.height || diameter || b.height) * sy,
  };
}
export function snap(p: Point, disable: boolean) {
  const { snapGrid, cell } = state().settings;
  return snapGrid && !disable
    ? { x: Math.round(p.x / cell) * cell, y: Math.round(p.y / cell) * cell }
    : p;
}
export function baseElement(p: Point, user: string, type: El['type']): El {
  const { color, strokeWidth, fillColor, lineStyle, options: o } = state();
  return {
    type,
    ...p,
    id: crypto.randomUUID(),
    createdBy: user,
    version: 1,
    updatedAt: Date.now(),
    color,
    strokeWidth,
    fill: fillColor,
    lineStyle,
    zIndex: 5,
    opacity: o.opacity,
    fillOpacity: o.fillOpacity,
  };
}
export function stretch(el: El, p: Point, from: Point, shift: boolean) {
  if (el.type === 'line') {
    const q = shift ? polar(from, distance(from, p), angle(from, p, true)) : p;
    return { ...el, points: [0, 0, q.x - from.x, q.y - from.y] };
  }
  const ratio = el.shape && aspect(el.shape, el.sides);
  const b = dragBounds(from, p, shift && !ratio);
  if (ratio) {
    b.width = Math.max(b.width, b.height * ratio);
    b.height = b.width / ratio;
    if (p.x < from.x) b.x = from.x - b.width;
    if (p.y < from.y) b.y = from.y - b.height;
  }
  return { ...el, ...b };
}
