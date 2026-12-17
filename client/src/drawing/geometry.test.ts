import { describe, expect, it } from 'vitest';
import type { BoardElement, Brush } from '../types';
import { shapes, aspect, bounds, paths, splitStroke, hitEraser } from './index';
import { enclosedArea, traceArea } from './fill';

const base: BoardElement = {
  id: 'source',
  createdBy: 'author',
  version: 1,
  updatedAt: 1,
  zIndex: 3,
  x: 10,
  y: 20,
  type: 'line',
  color: '#212121',
  strokeWidth: 2,
};

describe('shape and compass geometry', () => {
  it('has individually renderable templates in six groups', () => {
    expect(new Set(shapes.map((s) => s.id)).size).toBe(shapes.length);
    expect(new Set(shapes.map((s) => s.category)).size).toBe(6);
    for (const { id } of shapes) {
      const painting = paths({ ...base, type: 'shape', shape: id, width: 200, height: 100 });
      expect(painting.length).toBeGreaterThan(0);
      for (const path of painting) {
        expect(path.d).toMatch(/^M/);
        expect(path.d).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
    const cube = { ...base, type: 'shape' as const, shape: 'cube', width: 100, height: 100 };
    expect(paths(cube).some((p) => p.dash)).toBe(true);
    expect(paths({ ...cube, hiddenEdges: false }).some((p) => p.dash)).toBe(false);
  });
  it('maintains regular polygon side lengths at the suggested aspect', () => {
    for (const sides of [3, 5, 6, 9, 13]) {
      const shape = {
        ...base,
        type: 'shape' as const,
        shape: 'polygon',
        sides,
        width: aspect('polygon', sides)! * 100,
        height: 100,
      };
      const coords = paths(shape)[0]
        .d.match(/-?[.\d]+/g)!
        .map(Number);
      expect(coords.length).toBe(2 * sides);
      const lengths = Array.from({ length: sides }, (_, i) =>
        Math.hypot(
          coords[i * 2] - coords[(i * 2 + 2) % coords.length],
          coords[i * 2 + 1] - coords[(i * 2 + 3) % coords.length]
        )
      );
      expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(0.003);
    }
  });
  it('preserves exact arc geometry and separates sector fill and radii', () => {
    const arc = {
      ...base,
      type: 'compass' as const,
      radius: 100,
      startAngle: 0,
      sweepAngle: 90,
      fill: '#ccaabb',
      fillOpacity: 0.42,
    };
    expect(paths(arc)).toHaveLength(1);
    expect(paths(arc)[0].d).toBe('M100 0 A100 100 0 0 1 0 100');
    const sector = paths({ ...arc, sector: true, showCenter: true });
    expect(sector[0]).toMatchObject({ fill: arc.fill, opacity: 0.42 });
    expect(sector[0].d.endsWith('L0 0 Z')).toBe(true);
    expect(paths({ ...arc, sweepAngle: -270 })[0].d).toContain(' 0 1 0 ');
    expect(paths({ ...arc, sweepAngle: 360 })[0].d.match(/A/g)).toHaveLength(2);
    expect(bounds(arc)).toEqual({ x: -91, y: -81, width: 202, height: 202 });
  });
  it('respects rotated extents and old circle geometry', () => {
    expect(bounds({ ...base, type: 'rect', width: 120, height: 40, rotation: 90 })).toMatchObject({
      x: -31,
      y: 19,
      height: 122,
    });
    expect(bounds({ ...base, type: 'ellipse', radius: 50 })).toEqual({
      x: 9,
      y: 19,
      width: 102,
      height: 102,
    });
  });
});
describe('writing tools', () => {
  it('produces distinct strokes and single-pass highlights', () => {
    const brushes: Brush[] = ['pen', 'pencil', 'felt', 'marker', 'brush', 'calligraphy'];
    const strokes = brushes.map((brush) =>
      paths({ ...base, type: 'pen', brush, points: [0, 0, 10, 5, 30, 4, 50, 5] })
    );
    expect(new Set(strokes.map((p) => JSON.stringify(p))).size).toBe(6);
    expect(strokes[3]).toHaveLength(1);
    expect(strokes[3][0].opacity).toBeLessThan(1);
    expect(strokes[0][0].d).toMatch(/^M0 0 C.+50 5$/);
  });
  it('responds to pressure and preserves an explicitly disabled pressure setting', () => {
    const style = {
      ...base,
      type: 'pen' as const,
      brush: 'brush' as const,
      points: [0, 0, 20, 20, 30, 40],
    };
    const light = { ...style, pressures: [0.1, 0.1, 0.1] },
      heavy = { ...style, pressures: [0.9, 0.9, 0.9] };
    expect(paths(light)).not.toEqual(paths(heavy));
    expect(paths({ ...light, pressureSensitivity: 0 })).toEqual(
      paths({ ...heavy, pressureSensitivity: 0 })
    );
  });
});
describe('continuous erasure', () => {
  it('splits a sparse straight stroke exactly across a fast drag and interpolates pressure', () => {
    const el = { ...base, points: [0, 0, 100, 0], pressures: [0, 1] };
    const pieces = splitStroke(
      el,
      [
        { x: 60, y: -500 },
        { x: 60, y: 500 },
      ],
      9
    )!;
    expect(pieces.map((p) => p.points)).toEqual([
      [0, 0, 40, 0],
      [60, 0, 100, 0],
    ]);
    expect(pieces.map((p) => p.pressures)).toEqual([
      [0, 0.4],
      [0.6, 1],
    ]);
    expect(new Set(pieces.map((p) => p.id)).size).toBe(2);
    expect(el.points).toEqual([0, 0, 100, 0]);
  });
  it('cuts a rotated stroke, detects misses and total removal', () => {
    const el = { ...base, rotation: 90, points: [0, 0, 100, 0] };
    expect(splitStroke(el, [{ x: 10, y: 70 }], 4)).toHaveLength(2);
    expect(hitEraser(el, [{ x: 99, y: 70 }], 4)).toBe(false);
    expect(
      splitStroke(
        el,
        [
          { x: 10, y: 20 },
          { x: 10, y: 120 },
        ],
        4
      )
    ).toEqual([]);
  });
});
describe('bounded paint bucket', () => {
  it('traces loops around a square of four lines and a nested hole, refusing an open contour', () => {
    const walls = new Uint8Array(12 * 12);
    for (let i = 1; i <= 10; i++)
      walls[i + 12] = walls[i + 120] = walls[i * 12 + 1] = walls[i * 12 + 10] = 1;
    for (let i = 4; i <= 7; i++)
      walls[i + 48] = walls[i + 84] = walls[i * 12 + 4] = walls[i * 12 + 7] = 1;
    const area = enclosedArea(walls, 12, 12, 2, 2)!;
    expect(area.seen[12 * 5 + 5]).toBe(0);
    expect(area.seen[12 * 8 + 5]).toBe(1);
    const path = traceArea(area, 12, 1)!;
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path.match(/Z/g)).toHaveLength(2);
    expect(path).toContain('M0 0 L8 0 L8 8 L0 8 Z');
    walls[12 + 5] = 0;
    expect(enclosedArea(walls, 12, 12, 2, 2)).toBeNull();
  });
});
