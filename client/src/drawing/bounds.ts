import { richLayout } from '../workspace/richText';
import type { BoardElement } from '../types';
import { elementBounds, type Point } from '../utils/drawing';
import { textLines, lineHeight } from '../workspace/text';

export function localPoint(el: BoardElement, point: Point): Point {
  const x = point.x - el.x,
    y = point.y - el.y;
  if (!el.rotation) return { x, y };
  const theta = (el.rotation * Math.PI) / 180;
  const c = Math.cos(theta),
    s = Math.sin(theta);
  return { x: x * c + y * s, y: y * c - x * s };
}

const cache = new WeakMap<BoardElement, ReturnType<typeof elementBounds>>();
export function bounds(el: BoardElement) {
  const cached = cache.get(el);
  if (cached) return cached;
  const box = elementBounds(el);
  if (el.type === 'compass') {
    const r = Math.abs(el.radius || 0);
    box.x = el.x - r;
    box.y = el.y - r;
    box.width = box.height = r * 2;
  }
  if (el.type === 'text' || el.type === 'sticky') {
    const lines = textLines(el),
      size = el.fontSize || 16;
    const rich = el.richText ? richLayout(el) : null;
    box.width ||=
      rich?.width ?? lines.reduce((w, line) => Math.max(w, line.length), 1) * size * 0.75 + 10;
    box.height = Math.max(box.height, (rich?.height ?? lines.length * lineHeight(el)) + 10);
  }
  if (el.rotation && el.type !== 'compass') {
    const theta = (el.rotation * Math.PI) / 180,
      c = Math.cos(theta),
      s = Math.sin(theta);
    const x = box.x - el.x + box.width / 2,
      y = box.y - el.y + box.height / 2;
    const w = box.width * Math.abs(c) + box.height * Math.abs(s);
    const h = box.width * Math.abs(s) + box.height * Math.abs(c);
    box.x = el.x + x * c - y * s - w / 2;
    box.y = el.y + x * s + y * c - h / 2;
    box.width = w;
    box.height = h;
  }
  let pad = (el.strokeWidth || 0) * (el.lineCap === 'square' || el.brush === 'brush' ? 0.8 : 0.5);
  if (el.type === 'arrow' || el.shape === 'curveArrow') pad += 10 + el.strokeWidth * 1.5;
  if (el.lineStyle === 'wavy') pad += 4;
  if (el.type === 'compass' && el.showCenter) pad = Math.max(pad, 2);
  if (el.shape === 'curve' || el.shape === 'curveArrow' || el.type === 'pen') {
    // Cubic control points are no further than 1/3 of the shorter leg.
    const p = el.points || [];
    let extent = 0;
    for (let i = 2; i < p.length - 2; i += 2)
      extent = Math.max(
        extent,
        Math.min(
          Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]),
          Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1])
        )
      );
    pad += extent / 3;
  }
  const result = {
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
  };
  cache.set(el, result);
  return result;
}
