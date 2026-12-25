import type { BoardElement } from '../types';
import type { FlipSide, Widget } from '../../../server/src/socket/widgetSchema';

type FlipWidget = Extract<Widget, { kind: 'flip' }>;
export type FlipElement = BoardElement & { widget: FlipWidget };
export type FlipView = { side: FlipSide; changedAt: number };
export const isFlip = (el: BoardElement): el is FlipElement => el.widget?.kind === 'flip';
export const flipInsets = { x: 12, y: 38, bottom: 36 };
const faces = new WeakMap<FlipElement, Partial<Record<FlipSide, BoardElement>>>();

export function flipFace(el: FlipElement, side: FlipSide): BoardElement {
  const cached = faces.get(el) ?? {};
  if (cached[side]) return cached[side];
  const face: BoardElement = {
    ...el,
    type: 'text',
    text: el.widget[side],
    richText: side === 'front' ? el.widget.frontRich : el.widget.backRich,
    width: Math.max(1, (el.width ?? 0) - flipInsets.x * 2),
    height: Math.max(1, (el.height ?? 0) - flipInsets.y - flipInsets.bottom),
    fontSize: 14,
    fontFamily: 'Arial',
  };
  cached[side] = face;
  faces.set(el, cached);
  return face;
}

export function flipSideFor(el: FlipElement, present?: FlipView): FlipSide {
  return present?.side ?? (el.widget.flipped ? 'back' : 'front');
}

export function withVisibleFlip(el: BoardElement, views: Map<string, FlipView>): BoardElement {
  const view = views.get(el.id);
  return view && isFlip(el)
    ? { ...el, widget: { ...el.widget, flipped: view.side === 'back', flippedAt: undefined } }
    : el;
}
