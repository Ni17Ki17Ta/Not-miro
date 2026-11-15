import { describe, expect, it } from 'vitest';
import { dragBounds, elementBounds, elementSize, getWavyPoints, smoothStroke, translateElement } from '../utils/drawing';
import { imagePlacement, clipboardImages } from '../hooks/useImageInsertion';
import { useBoardStore } from '../store/board';
import type { BoardElement } from '../types';

const element = (id: string, type: BoardElement['type'] = 'rect'): BoardElement => ({
  id, type, x: 10, y: 20, width: 80, height: 30, color: '#000', strokeWidth: 2,
  zIndex: 5, createdBy: 'user', version: 1, updatedAt: 1,
});

describe('ellipse geometry', () => {
  it.each([[80, 30], [-80, 30], [80, -30], [-80, -30]])('draws an oval and a Shift-circle toward %s,%s', (dx, dy) => {
    const oval = dragBounds({ x: 100, y: 100 }, { x: 100 + dx, y: 100 + dy });
    expect(oval.width).toBe(80);
    expect(oval.height).toBe(30);
    const circle = dragBounds({ x: 100, y: 100 }, { x: 100 + dx, y: 100 + dy }, true);
    expect(circle.width).toBe(80);
    expect(circle.height).toBe(80);
    expect(circle.x).toBe(dx < 0 ? 20 : 100);
    expect(circle.y).toBe(dy < 0 ? 20 : 100);
  });
  it('keeps old saved circles with zero dimensions visible', () => {
    expect(elementSize({ ...element('legacy', 'ellipse'), width: 0, height: 0, radius: 15 })).toEqual({ width: 30, height: 30 });
  });
});

describe('regular waves and handwriting', () => {
  it('produces the same wave for sparse, dense and repeated collinear input points', () => {
    const sparse = getWavyPoints([0, 0, 100, 0]);
    const dense = getWavyPoints(Array.from({ length: 101 }, (_, i) => [i, 0]).flat());
    expect(dense).toHaveLength(sparse.length);
    dense.forEach((value, i) => expect(value).toBeCloseTo(sparse[i], 10));
    getWavyPoints([0, 0, 0, 0, 20, 0, 100, 0]).forEach((value, i) => expect(value).toBeCloseTo(sparse[i], 10));
    expect(sparse.slice(0, 2)).toEqual([0, 0]);
    expect(sparse.slice(-2)).toEqual([100, 0]);
    for (let i = 1; i < sparse.length; i += 2) expect(Math.abs(sparse[i])).toBeLessThanOrEqual(4);
    expect(sparse[9]).toBeCloseTo(4); // crest at distance 5
    expect(sparse[41]).toBeCloseTo(4); // next crest at distance 25
  });
  it('handles zero-length paths and maintains endpoints on bends', () => {
    expect(getWavyPoints([4, 7, 4, 7]).every(Number.isFinite)).toBe(true);
    const wave = getWavyPoints([10, 20, 50, 20, 50, 70]);
    expect(wave.slice(0, 2)).toEqual([10, 20]);
    expect(wave.slice(-2)).toEqual([50, 70]);
  });
  it('reduces small handwriting jitter while preserving endpoints and intentional corners', () => {
    const raw = Array.from({ length: 61 }, (_, i) => [i * 1.5, i === 0 || i === 60 ? 0 : (i % 2 ? 0.5 : -0.5)]).flat();
    const smooth = smoothStroke(raw);
    const rms = (points: number[]) => Math.sqrt(points.filter((_, i) => i % 2 === 1).reduce((sum, y) => sum + y * y, 0) / (points.length / 2));
    expect(rms(smooth)).toBeLessThan(rms(raw) * 0.7);
    expect(smooth.slice(0, 2)).toEqual(raw.slice(0, 2));
    expect(smooth.slice(-2)).toEqual(raw.slice(-2));
    const corner = smoothStroke([0, 30, 0, 0, 30, 0]);
    expect(corner.some((v, i) => i % 2 === 0 && v === 0 && corner[i + 1] === 0)).toBe(true);
  });
});

describe('group movement', () => {
  it('moves mixed shapes and absolute-coordinate strokes together and undoes the whole gesture', () => {
    const store = useBoardStore.getState();
    store.resetBoard();
    const before = [element('rect'), { ...element('oval', 'ellipse'), x: -100 },
      { ...element('stroke', 'pen'), x: 5, y: -10, points: [100, 200, 150, 250] }];
    store.setElements(before);
    const changes = before.map((el) => ({ before: el, after: translateElement(el, 30, -40) }));
    for (const change of changes) store.updateElement(change.after);
    store.pushHistory({ type: 'update', element: changes[0].after, changes });
    for (const { before: old, after } of changes) {
      const a = elementBounds(old), b = elementBounds(after);
      expect(b.x - a.x).toBe(30);
      expect(b.y - a.y).toBe(-40);
      expect(after.points).toEqual(old.points);
    }
    store.undo();
    expect(Array.from(useBoardStore.getState().elements.values())).toEqual(before);
    store.redo();
    expect(Array.from(useBoardStore.getState().elements.values())).toEqual(changes.map((c) => c.after));
  });
});

describe('clipboard insertion', () => {
  it('centers images at the pointer in world coordinates after pan and zoom', () => {
    expect(imagePlacement(1000, 500, { x: 500, y: 300 }, { x: 100, y: -100, scale: 2 }))
      .toEqual({ x: 50, y: 125, width: 300, height: 150 });
  });
  it('accepts image clipboard files and leaves ordinary text alone', () => {
    const file = { type: 'image/png' } as File;
    const items = [{ kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'image/png', getAsFile: () => file }];
    expect(clipboardImages({ items: items as unknown as DataTransferItemList })).toEqual([file]);
    expect(clipboardImages({ items: [items[0]] as unknown as DataTransferItemList })).toEqual([]);
  });
});
