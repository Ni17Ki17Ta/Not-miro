import type { Point } from '../utils/drawing';
import type { View } from '../workspace/settings';
import { zoomAt } from './render';
type Wheel = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'
>;
export function moveByWheel(
  view: View,
  pointer: Point,
  event: Wheel,
  height: number,
  sensitivity: number,
): View {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
  const dx = event.deltaX * unit,
    dy = event.deltaY * unit;
  // Browser pinch supplies Ctrl+wheel. Discrete vertical wheels keep zooming.
  const notch =
    event.deltaMode !== 0 || (dx === 0 && [100, 120].some((step) => dy !== 0 && dy % step === 0));
  if (!event.ctrlKey && !event.metaKey && (event.shiftKey || !notch || dx !== 0)) {
    const horizontal = event.shiftKey && dx === 0;
    return { ...view, x: view.x - (horizontal ? dy : dx), y: view.y - (horizontal ? 0 : dy) };
  }
  const scale = view.scale * Math.exp(-Math.max(-180, Math.min(180, dy)) * 0.002 * sensitivity);
  return zoomAt(view, pointer, Math.max(0.1, scale));
}
