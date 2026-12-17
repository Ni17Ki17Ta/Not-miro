import { useEffect } from 'react';
import { isEditableTarget } from '../utils/dom';

export function useHotkeys(onUndo: () => void, onRedo: () => void) {

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (isEditableTarget(target) || document.querySelector('dialog[open]')) return;

      // Ctrl+Z / Cmd+Z — отменить
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        onUndo();
        return;
      }
      // Ctrl+Y / Ctrl+Shift+Z — повторить
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        onRedo();
        return;
      }

    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onUndo, onRedo]);
}
