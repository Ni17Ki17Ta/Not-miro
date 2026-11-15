import type { BoardElement } from '../types';

export interface Point { x: number; y: number }

export function dragBounds(start: Point, end: Point, square = false) {
  let dx = end.x - start.x, dy = end.y - start.y;
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * side;
    dy = (dy < 0 ? -1 : 1) * side;
  }
  return { x: start.x + Math.min(0, dx), y: start.y + Math.min(0, dy), width: Math.abs(dx), height: Math.abs(dy) };
}

export function elementSize(el: BoardElement) {
  if (el.type === 'ellipse' && el.radius && !el.width && !el.height) {
    return { width: el.radius * 2, height: el.radius * 2 };
  }
  return { width: el.width ?? (el.radius ?? 0) * 2, height: el.height ?? (el.radius ?? 0) * 2 };
}

export function elementOrigin(el: BoardElement): Point {
  if (el.type !== 'ellipse') return { x: el.x, y: el.y };
  const { width, height } = elementSize(el);
  return { x: el.x + width / 2, y: el.y + height / 2 };
}

export function elementBounds(el: BoardElement) {
  if (el.points?.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < el.points.length; i += 2) {
      minX = Math.min(minX, el.points[i]); maxX = Math.max(maxX, el.points[i]);
      minY = Math.min(minY, el.points[i + 1]); maxY = Math.max(maxY, el.points[i + 1]);
    }
    return { x: el.x + minX, y: el.y + minY, width: maxX - minX, height: maxY - minY };
  }
  const { width, height } = elementSize(el);
  return { x: el.x + Math.min(0, width), y: el.y + Math.min(0, height), width: Math.abs(width), height: Math.abs(height) };
}

export function translateElement(el: BoardElement, dx: number, dy: number): BoardElement {
  return { ...el, x: el.x + dx, y: el.y + dy };
}

function pathSamples(points: number[], spacing: number): { points: Point[]; distances: number[]; total: number } {
  const vertices: Point[] = [];
  const lengths = [0];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const point = { x: points[i], y: points[i + 1] };
    const previous = vertices[vertices.length - 1];
    if (previous) {
      const length = Math.hypot(point.x - previous.x, point.y - previous.y);
      if (length < 1e-8) continue;
      lengths.push(lengths[lengths.length - 1] + length);
    }
    vertices.push(point);
  }
  const total = lengths[lengths.length - 1];
  if (vertices.length < 2) return { points: vertices, distances: [0], total: 0 };
  const distances: number[] = [];
  for (let d = 0; d < total; d += spacing) distances.push(d);
  distances.push(total);
  let segment = 0;
  const samples = distances.map((distance) => {
    while (segment < vertices.length - 2 && lengths[segment + 1] < distance) segment++;
    const t = (distance - lengths[segment]) / (lengths[segment + 1] - lengths[segment]);
    const a = vertices[segment], b = vertices[segment + 1];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
  return { points: samples, distances, total };
}

// Phase is measured along the whole path, never restarted at mouse samples.
export function getWavyPoints(points: number[], amplitude = 4, period = 20): number[] {
  if (points.length < 4) return points;
  const path = pathSamples(points, Math.min(2, period / 16));
  return path.points.flatMap((p, i, samples) => {
    const before = samples[Math.max(0, i - 2)], after = samples[Math.min(samples.length - 1, i + 2)];
    const dx = after.x - before.x, dy = after.y - before.y;
    const length = Math.hypot(dx, dy) || 1;
    const distance = path.distances[i];
    const taper = Math.min(1, distance / (period / 4), (path.total - distance) / (period / 4));
    const offset = Math.sin(distance * 2 * Math.PI / period) * amplitude * taper;
    return [p.x - dy / length * offset, p.y + dx / length * offset];
  });
}

// Uniform spatial sampling avoids dependence on pointer event frequency.
// Protect pronounced corners; gently filter only small directional jitter.
export function smoothStroke(points: number[], spacing = 1.5): number[] {
  if (points.length < 6) return points;
  const path = pathSamples(points, spacing).points;
  const corners = new Set<number>();
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[Math.max(0, i - 2)], p = path[i], b = path[Math.min(path.length - 1, i + 2)];
    const ax = p.x - a.x, ay = p.y - a.y, bx = b.x - p.x, by = b.y - p.y;
    const cosine = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
    if (cosine < 0.5) corners.add(i);
  }
  let result = path;
  for (let pass = 0; pass < 2; pass++) {
    result = result.map((p, i, samples) => {
      if (i === 0 || i === samples.length - 1 || corners.has(i)) return p;
      const a = samples[i - 1], b = samples[i + 1];
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return result.flatMap((p) => [p.x, p.y]);
}
