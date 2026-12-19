import { useLayoutEffect, type RefObject } from 'react';

type Anchor = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

export function useAnchoredPanel(
  panelRef: RefObject<HTMLElement>,
  anchor: (() => Anchor | undefined) | undefined,
  placement: 'side' | 'above' | 'selection',
) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || !anchor) return;
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
    const update = () => {
      const target = anchor();
      if (!target) return;
      const { offsetWidth: width, offsetHeight: height } = panel;
      const viewport = document.documentElement;
      const edge = 8,
        gap = placement === 'selection' ? Math.min(42, Math.max(31, height / 2)) : 8;
      const right = viewport.clientWidth - width - edge;
      const bottom = viewport.clientHeight - height - edge;
      const x =
        placement === 'side'
          ? target.right + gap <= right
            ? target.right + gap
            : target.left - gap - width
          : (target.left + target.right - width) / 2;
      const above = target.top - gap - height;
      const y =
        placement === 'side'
          ? (target.top + target.bottom - height) / 2
          : above >= edge
            ? above
            : target.bottom + gap;
      panel.style.setProperty('--anchor-left', clamp(x, edge, right) + 'px');
      panel.style.setProperty('--anchor-top', clamp(y, edge, bottom) + 'px');
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [panelRef, anchor, placement]);
}
