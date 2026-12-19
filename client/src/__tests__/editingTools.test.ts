import { expect, it } from 'vitest';
import { moveByWheel } from '../canvas/wheel';
import { world } from '../canvas/render';
import {
  replaceText,
  richParagraphs,
  styleParagraphs,
  styleText,
  textStyle,
} from '../workspace/richText';
import type { BoardElement } from '../types';
import { paths } from '../drawing';
import { elementSchema } from '../../../server/src/socket/operationSchema';

const rectangle: BoardElement = {
  id: 'object',
  type: 'text',
  x: 0,
  y: 0,
  text: 'Привет мир',
  color: '#223322',
  strokeWidth: 2,
  zIndex: 5,
  createdBy: 'author',
  version: 1,
  updatedAt: 0,
};

it('preserves selected formatting and renumbers paragraphs when Enter inserts another list item', () => {
  let el = styleText(rectangle, { start: 7, end: 10 }, { bold: true, highlight: '#fff09c' });
  expect(textStyle(el, 7).bold).toBe(true);
  expect(textStyle(el, 6).bold).toBeUndefined();
  el = styleParagraphs(el, undefined, { list: 'number', align: 'center' });
  el = replaceText(el, 'Привет мир\nДругой пункт', { start: 10, end: 10 });
  expect(richParagraphs(el).map((line) => line.prefix)).toEqual(['1. ', '2. ']);
  expect(el.richText?.paragraphs?.[1].align).toBe('center');
  expect(elementSchema.safeParse(el).success).toBe(true);
});

it('pans a two-axis pixel scroll and keeps the pinch point fixed', () => {
  const view = { x: 12, y: 4, scale: 1.5 },
    at = { x: 80, y: 90 };
  const wheel = {
    deltaX: 3,
    deltaY: -12,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  };
  expect(moveByWheel(view, at, wheel, 500, 1)).toEqual({ x: 9, y: 16, scale: 1.5 });
  const zoom = moveByWheel(view, at, { ...wheel, deltaX: 0, ctrlKey: true }, 500, 1);
  expect(zoom.scale).toBeGreaterThan(view.scale);
  expect(world(at, zoom).x).toBeCloseTo(world(at, view).x);
  expect(world(at, zoom).y).toBeCloseTo(world(at, view).y);
});

it('validates the heart and renders each arrowhead as a separate solid path', () => {
  const heart = {
    ...rectangle,
    type: 'shape',
    shape: 'heart',
    width: 80,
    height: 70,
    fill: '#fff000',
  };
  expect(elementSchema.safeParse(heart).success).toBe(true);
  expect(paths(heart as BoardElement)[0].fill).toBe('#fff000');
  for (const arrow of [
    { ...rectangle, type: 'arrow', shape: 'lineArrow', points: [0, 0, 50, 0] },
    { ...rectangle, type: 'polyline', shape: 'curveArrow', points: [0, 0, 30, 50, 60, 0] },
  ]) {
    expect(elementSchema.safeParse(arrow).success).toBe(true);
    const [curve, head] = paths({ ...arrow, lineStyle: 'dashed' } as BoardElement);
    expect(curve.dash?.length).toBeGreaterThan(0);
    expect(head.d).toContain(arrow.points.at(-2) + ' ' + arrow.points.at(-1));
    expect(head.dash).toBeUndefined();
  }
});
