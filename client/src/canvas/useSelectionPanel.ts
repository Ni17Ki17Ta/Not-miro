import { useCallback, type RefObject } from 'react';
import { useBoardStore } from '../store/board';
import { useAnchoredPanel } from '../utils/overlayPosition';
import type { Rect } from '../workspace/settings';

export function useSelectionPanel(ref: RefObject<HTMLElement>, box: Rect | undefined) {
  const view = useBoardStore((s) => s.viewport);
  const moving = useBoardStore((s) => s.transforming);
  const anchor = useCallback(
    () =>
      box && {
        left: view.x + box.x * view.scale,
        right: view.x + (box.x + box.width) * view.scale,
        top: view.y + box.y * view.scale,
        bottom: view.y + (box.y + box.height) * view.scale,
      },
    [box, view],
  );
  useAnchoredPanel(ref, box ? anchor : undefined, 'selection');
  return moving;
}
