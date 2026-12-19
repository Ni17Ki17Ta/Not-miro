import type { BoardElement } from '../types';
import { elementSize, getWavyPoints } from '../utils/drawing';
import { shapeGeometry, n } from './shapes';

export interface PaintPath {
  d: string;
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  dash?: number[];
  opacity?: number;
  lineCap?: 'round' | 'square' | 'butt';
}

function filled(el: BoardElement, d: string): PaintPath[] {
  return el.fill && el.fill !== 'transparent'
    ? [{ d, fill: el.fill, opacity: el.fillOpacity ?? 1 }]
    : [];
}

function outline(el: BoardElement, d: string): PaintPath {
  const w = el.strokeWidth;
  return {
    d,
    stroke: el.color,
    strokeWidth: w,
    lineCap: el.lineCap ?? 'round',
    dash:
      el.lineStyle === 'dashed'
        ? [Math.max(8, 3 * w), Math.max(5, 2 * w)]
        : el.lineStyle === 'dotted'
          ? [Math.max(0.1, w * 0.1), Math.max(4, 2 * w)]
          : undefined,
  };
}

const circle = (r: number) =>
  'M' +
  n(r) +
  ' 0 A' +
  n(r) +
  ' ' +
  n(r) +
  ' 0 1 1 ' +
  n(-r) +
  ' 0 A' +
  n(r) +
  ' ' +
  n(r) +
  ' 0 1 1 ' +
  n(r) +
  ' 0 Z';

function compass(el: BoardElement): PaintPath[] {
  const r = Math.abs(el.radius || 0);
  const start = el.startAngle ?? 0,
    sweep = el.sweepAngle ?? 360;
  const full = Math.abs(sweep) >= 359.9999;
  const point = (angle: number) =>
    n(r * Math.cos((angle * Math.PI) / 180)) + ' ' + n(r * Math.sin((angle * Math.PI) / 180));
  const a = point(start),
    b = point(start + sweep);
  const arc = full
    ? circle(r)
    : 'M' +
      a +
      ' A' +
      n(r) +
      ' ' +
      n(r) +
      ' 0 ' +
      +(Math.abs(sweep) > 180) +
      ' ' +
      +(sweep > 0) +
      ' ' +
      b;
  const shape = el.sector && !full ? arc + ' L0 0 Z' : arc;
  const result = full || el.sector ? filled(el, shape) : [];
  result.push(outline(el, shape));
  if (el.showRadii && (!el.sector || full)) result.push(outline(el, 'M' + a + ' L0 0 ' + b));
  if (el.showCenter) result.push({ d: circle(Math.max(2, el.strokeWidth * 1.1)), fill: el.color });
  return result;
}

function polyline(points: number[]) {
  if (points.length < 2) return '';
  let d = 'M' + n(points[0]) + ' ' + n(points[1]);
  for (let i = 2; i < points.length; i += 2) d += ' L' + n(points[i]) + ' ' + n(points[i + 1]);
  return d;
}

// Smooth jitter only where the stroke keeps its direction. High curvature
// samples and the first and last vertex are fixed throughout filtering.
function filter(points: number[], amount: number) {
  if (!amount || points.length < 6) return points;
  const out = points.slice();
  for (let i = 2; i < points.length - 2; i += 2) {
    const dx = points[i] - points[i - 2],
      dy = points[i + 1] - points[i - 1];
    const ex = points[i + 2] - points[i],
      ey = points[i + 3] - points[i + 1];
    const cosine = (dx * ex + dy * ey) / (Math.hypot(dx, dy) * Math.hypot(ex, ey) || 1);
    const k = Math.min(1, Math.max(0, (cosine - 0.15) * 3)) * amount * 0.3;
    out[i] += (ex - dx) * k;
    out[i + 1] += (ey - dy) * k;
  }
  return out;
}

// Nonuniform Catmull–Rom with tangents clamped to the shorter segment.
// Sampling is bounded by the number of input points, even at very low zoom.
function splineTangents(p: number[], amount: number, corners: boolean) {
  const tangents = new Float64Array(p.length);
  for (let i = 2; i < p.length - 2; i += 2) {
    const dx = p[i] - p[i - 2],
      dy = p[i + 1] - p[i - 1],
      ex = p[i + 2] - p[i],
      ey = p[i + 3] - p[i + 1];
    const a = Math.hypot(dx, dy),
      b = Math.hypot(ex, ey);
    if (!a || !b || (corners && (dx * ex + dy * ey) / (a * b) < 0.15)) continue;
    const k = (Math.min(a, b) * amount) / 6;
    tangents[i] = (dx / a + ex / b) * k;
    tangents[i + 1] = (dy / a + ey / b) * k;
  }
  return tangents;
}

function spline(p: number[], amount: number, corners: boolean) {
  if (!amount || p.length < 6) return polyline(p);
  const tangents = splineTangents(p, amount, corners);
  let d = 'M' + n(p[0]) + ' ' + n(p[1]);
  for (let i = 2; i < p.length; i += 2) {
    d +=
      ' C' +
      n(p[i - 2] + tangents[i - 2]) +
      ' ' +
      n(p[i - 1] + tangents[i - 1]) +
      ' ' +
      n(p[i] - tangents[i]) +
      ' ' +
      n(p[i + 1] - tangents[i + 1]) +
      ' ' +
      n(p[i]) +
      ' ' +
      n(p[i + 1]);
  }
  return d;
}

function variableStroke(el: BoardElement, p: number[], amount: number): PaintPath[] {
  const left: number[] = [],
    right: number[] = [];
  let previousWidth = 0;
  let startCap = '',
    endCap = '';
  for (let i = 0; i < p.length; i += 2) {
    const a = Math.max(0, i - 2),
      b = Math.min(p.length - 2, i + 2);
    const dx = p[b] - p[a],
      dy = p[b + 1] - p[a + 1],
      length = Math.hypot(dx, dy) || 1;
    const pressure = el.pressures?.[i / 2] ?? 0.5;
    const sensitivity = el.pressureSensitivity ?? 0.75;
    const pressureFactor = Math.max(0.15, 1 + (pressure * 2 - 1) * sensitivity);
    const speed = length / (i === 0 || b === i ? 1 : 2);
    const nib =
      el.brush === 'calligraphy'
        ? 0.16 + 0.84 * Math.abs((dx + dy) / length / Math.SQRT2)
        : 0.25 + 0.75 / (1 + speed / 13);
    const target = (Math.min(1.3, nib * pressureFactor) * el.strokeWidth) / 2;
    const r = previousWidth ? 0.45 * previousWidth + 0.55 * target : target;
    previousWidth = r;
    const cap = el.lineCap === 'square' ? (a === i ? -r : b === i ? r : 0) : 0;
    const x = p[i] + (dx / length) * cap,
      y = p[i + 1] + (dy / length) * cap;
    left.push(x - (dy * r) / length, y + (dx * r) / length);
    right.push(x + (dy * r) / length, y - (dx * r) / length);
    if (i === 0) startCap = ' A' + n(r) + ' ' + n(r) + ' 0 0 0 ' + n(left[0]) + ' ' + n(left[1]);
    if (i === p.length - 2)
      endCap = ' A' + n(r) + ' ' + n(r) + ' 0 0 0 ' + n(right[i]) + ' ' + n(right[i + 1]);
  }
  const reverse: number[] = [];
  for (let i = right.length - 2; i >= 0; i -= 2) reverse.push(right[i], right[i + 1]);
  const rounded = !el.lineCap || el.lineCap === 'round';
  const d =
    spline(left, amount, true) +
    (rounded ? endCap : ' L' + n(reverse[0]) + ' ' + n(reverse[1])) +
    spline(reverse, amount, true).replace(/^M[^CL]+/, '') +
    (rounded ? startCap : '') +
    ' Z';
  return [{ d, fill: el.color }];
}

function strokes(el: BoardElement): PaintPath[] {
  const raw = el.points ?? [];
  if (raw.length < 2) return [];
  const pen = el.type === 'pen';
  const amount = pen
    ? (el.smoothing ?? 0.7)
    : el.shape === 'curve' || el.shape === 'curveArrow'
      ? 1
      : 0;
  let p = pen ? filter(raw, amount) : raw;
  if (p.length === 2) p = [...p, p[0] + 0.001, p[1]];
  if (el.lineStyle === 'wavy' && el.type !== 'polyline') {
    let length = 0;
    for (let i = 2; i < p.length; i += 2)
      length += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    if (length > 0 && length <= 30_000) p = getWavyPoints(p);
  }
  if (pen && (el.brush === 'brush' || el.brush === 'calligraphy') && p.length >= 4)
    return variableStroke(el, p, amount);
  const d = spline(p, amount, pen);
  const path = outline(el, d);
  if (el.type === 'arrow' || el.shape === 'curveArrow') {
    const i = p.length - 2;
    let previous = i - 2;
    while (previous > 0 && p[previous] === p[i] && p[previous + 1] === p[i + 1]) previous -= 2;
    const tangents = amount && p.length >= 6 ? splineTangents(p, amount, false) : null;
    const angle = Math.atan2(
      p[i + 1] - p[previous + 1] - (tangents?.[previous + 1] ?? 0),
      p[i] - p[previous] - (tangents?.[previous] ?? 0),
    );
    const size = 10 + el.strokeWidth * 1.5;
    const wing = (shift: number) =>
      [n(p[i] - size * Math.cos(angle + shift)), n(p[i + 1] - size * Math.sin(angle + shift))].join(
        ' ',
      );
    const head = outline(
      el,
      'M' + wing(-0.5) + ' L' + n(p[i]) + ' ' + n(p[i + 1]) + ' L' + wing(0.5),
    );
    return [path, { ...head, dash: undefined }];
  }
  if (el.brush === 'pencil') {
    // Deterministic fibres. No random state or canvas texture to serialise.
    const result = [{ ...path, opacity: 0.46 }];
    const width = Math.min(2, el.strokeWidth / 5);
    for (let j = 0; j < 3; j++) {
      const grain = p.map((v, i) => v + Math.sin((j + 7) * (i + 1) * 1.272) * el.strokeWidth * 0.3);
      result.push({
        ...outline(el, spline(grain, amount, true)),
        strokeWidth: width,
        opacity: 0.43,
        dash: [1 + j, 1.7, 0.6, 1 + j * 0.3],
      });
    }
    return result;
  }
  if (el.brush === 'felt')
    return [
      { ...path, lineCap: el.lineCap ?? 'square' },
      { ...path, strokeWidth: el.strokeWidth * 0.55, opacity: 0.3 },
    ];
  // One stroked path instead of separate segments avoids self-darkening.
  if (el.brush === 'marker')
    return [
      { ...path, lineCap: el.lineCap ?? 'square', opacity: el.opacity === undefined ? 0.35 : 1 },
    ];
  return [path];
}

function build(el: BoardElement): PaintPath[] {
  if (el.type === 'image' || el.type === 'text' || el.type === 'sticky') return [];
  if (el.type === 'compass') return compass(el);
  if (el.type === 'region') return filled(el, el.regionPath || '');
  if (['line', 'pen', 'polyline', 'arrow'].includes(el.type)) return strokes(el);
  const { width, height } = elementSize(el);
  const [d, details, hidden] = shapeGeometry(el.shape || el.type, width, height, el.sides);
  if (!d) return [];
  const result = d.endsWith('Z') ? filled(el, d) : [];
  result.push(outline(el, d));
  if (details) result.push(outline(el, details));
  if (hidden && el.hiddenEdges !== false) result.push({ ...outline(el, hidden), dash: [6, 5] });
  return result;
}

const cache = new WeakMap<BoardElement, PaintPath[]>();
export function paths(el: BoardElement): PaintPath[] {
  const existing = cache.get(el);
  if (existing) return existing;
  const result = build(el);
  cache.set(el, result);
  return result;
}
