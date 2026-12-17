import type { BoardElement } from '../types';
import type { Point } from '../utils/drawing';
import { bounds, localPoint } from './bounds';
import { paths, type PaintPath } from './paint';

type Interval = [number, number];
type Capsule = { a: Point; b: Point; minX: number; minY: number; maxX: number; maxY: number };
function capsules(trail: Point[], r: number) {
  const segments: Capsule[] = [];
  for (let i = 0; i < Math.max(1, trail.length - 1); i++) {
    const a = trail[i],
      b = trail[i + 1] ?? a;
    segments.push({
      a,
      b,
      minX: Math.min(a.x, b.x) - r,
      minY: Math.min(a.y, b.y) - r,
      maxX: Math.max(a.x, b.x) + r,
      maxY: Math.max(a.y, b.y) + r,
    });
  }
  return segments;
}

function clip(lo: number, hi: number, p: number, delta: number, interval: Interval) {
  if (!delta) return lo <= p && p <= hi;
  const x = (lo - p) / delta,
    y = (hi - p) / delta;
  interval[0] = Math.max(interval[0], Math.min(x, y));
  interval[1] = Math.min(interval[1], Math.max(x, y));
  return interval[1] >= interval[0];
}

// Clip the current stroke segment against a swept disk. Its rectangular
// spine and two circular caps give exact cuts, including very fast drags.
function cut(
  x: number,
  y: number,
  dx: number,
  dy: number,
  c: Capsule,
  r: number,
  intervals: Interval[]
) {
  const { a, b } = c;
  const vx = b.x - a.x,
    vy = b.y - a.y,
    length = Math.hypot(vx, vy);
  const speed2 = dx * dx + dy * dy;
  for (const center of [a, b]) {
    const px = x - center.x,
      py = y - center.y;
    if (!speed2) {
      if (px * px + py * py <= r * r) intervals.push([0, 1]);
    } else {
      const t = -(dx * px + dy * py) / speed2;
      const d2 = (px + t * dx) ** 2 + (py + t * dy) ** 2;
      if (d2 <= r * r) {
        const half = Math.sqrt((r * r - d2) / speed2);
        if (t + half >= 0 && t - half <= 1)
          intervals.push([Math.max(0, t - half), Math.min(1, t + half)]);
      }
    }
    if (!length) return;
  }
  const u = vx / length,
    v = vy / length,
    ax = x - a.x,
    ay = y - a.y;
  const span: Interval = [0, 1];
  if (
    clip(0, length, ax * u + ay * v, dx * u + dy * v, span) &&
    clip(-r, r, ay * u - ax * v, dy * u - dx * v, span)
  )
    intervals.push(span);
}

function intersects(el: BoardElement, trail: Point[], r: number) {
  if (!trail.length) return false;
  const box = bounds(el);
  for (let i = 0; i < trail.length; i++) {
    const a = trail[i],
      b = trail[i + 1] ?? a;
    if (
      Math.max(a.x, b.x) >= box.x - r &&
      Math.min(a.x, b.x) <= box.x + box.width + r &&
      Math.max(a.y, b.y) >= box.y - r &&
      Math.min(a.y, b.y) <= box.y + box.height + r
    )
      return true;
  }
  return false;
}

function split(
  el: BoardElement,
  trail: Point[],
  radius: number,
  hitOnly: boolean
): BoardElement[] | null {
  const p = el.points;
  if (!p?.length || !intersects(el, trail, radius)) return null;
  const r = radius + el.strokeWidth * 0.5;
  const segments = capsules(
    trail.map((q) => localPoint(el, q)),
    r
  );
  const fragments: BoardElement[] = [];
  let points: number[] = [],
    pressures: number[] = [],
    changed = false;
  const finish = () => {
    if (points.length >= 4)
      fragments.push({
        ...el,
        id: crypto.randomUUID(),
        points,
        pressures: el.pressures ? pressures : undefined,
      });
    points = [];
    pressures = [];
  };
  for (let i = 0; i < Math.max(2, p.length - 2); i += 2) {
    const x = p[i],
      y = p[i + 1],
      nextX = p[i + 2] ?? x,
      nextY = p[i + 3] ?? y,
      dx = nextX - x,
      dy = nextY - y;
    const minX = Math.min(x, nextX),
      maxX = Math.max(x, nextX),
      minY = Math.min(y, nextY),
      maxY = Math.max(y, nextY);
    const intervals: Interval[] = [];
    for (const c of segments) {
      if (c.minX > maxX || c.maxX < minX || c.minY > maxY || c.maxY < minY) continue;
      cut(x, y, dx, dy, c, r, intervals);
      if (hitOnly && intervals.length) return [];
    }
    if (hitOnly) continue;
    const add = (t: number) => {
      const px = x + t * dx,
        py = y + t * dy;
      if (points.length && points[points.length - 2] === px && points[points.length - 1] === py)
        return;
      points.push(px, py);
      if (el.pressures) {
        const a = el.pressures[i / 2] ?? 0.5,
          b = el.pressures[i / 2 + 1] ?? a;
        pressures.push(a + (b - a) * t);
      }
    };
    let t = 0;
    for (const [a, b] of intervals.sort((lhs, rhs) => lhs[0] - rhs[0])) {
      if (b <= t) continue;
      changed = true;
      if (a > t) {
        add(t);
        add(a);
      }
      finish();
      t = b;
    }
    if (t < 1) {
      add(t);
      add(1);
    }
  }
  if (!changed) return null;
  finish();
  return fragments;
}

export function splitStroke(el: BoardElement, trail: Point[], radius: number) {
  return split(el, trail, radius, false);
}

let context: CanvasRenderingContext2D | null;
const cache = new WeakMap<PaintPath, Path2D>();
export function hitEraser(el: BoardElement, trail: Point[], radius: number): boolean {
  if (!intersects(el, trail, radius)) return false;
  if (el.points?.length && el.shape !== 'curve' && el.lineStyle !== 'wavy')
    return split(el, trail, radius, true) !== null;
  const points = trail.map((p) => localPoint(el, p));
  const box = bounds(el);
  const paints = paths(el);
  const vector = paints.length > 0;
  if (vector) context ??= document.createElement('canvas').getContext('2d');
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[i + 1] ?? a,
      dx = b.x - a.x,
      dy = b.y - a.y;
    const start = trail[i],
      end = trail[i + 1] ?? start,
      span: Interval = [0, 1];
    if (
      !clip(box.x - radius, box.x + box.width + radius, start.x, end.x - start.x, span) ||
      !clip(box.y - radius, box.y + box.height + radius, start.y, end.y - start.y, span)
    )
      continue;
    if (!vector || !context) {
      if (
        clip(-radius, (el.width || box.width) + radius, a.x, dx, span) &&
        clip(-radius, (el.height || box.height) + radius, a.y, dy, span)
      )
        return true;
      continue;
    }
    const steps = Math.max(
      1,
      Math.min(
        8192,
        Math.ceil((Math.hypot(dx, dy) * (span[1] - span[0])) / Math.max(0.5, radius * 0.65))
      )
    );
    for (const paint of paints) {
      const path = cache.get(paint) ?? new Path2D(paint.d);
      cache.set(paint, path);
      context.lineCap = paint.lineCap ?? 'round';
      context.lineJoin = 'round';
      context.lineWidth = (paint.strokeWidth ?? 0) + 2 * radius;
      for (let j = 0; j <= steps; j++) {
        const t = span[0] + ((span[1] - span[0]) * j) / steps,
          x = a.x + t * dx,
          y = a.y + t * dy;
        if (
          (paint.fill &&
            context.isPointInPath(path, x, y, el.type === 'region' ? 'evenodd' : 'nonzero')) ||
          context.isPointInStroke(path, x, y)
        )
          return true;
      }
    }
  }
  return false;
}
