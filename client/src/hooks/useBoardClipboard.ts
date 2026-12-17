import { allows } from '../../../server/src/services/accessPolicy';
import { contents } from '../boardTools/model';
import { useCallback, useEffect, type RefObject } from 'react';
import { useBoardStore } from '../store/board';
import { isEditableTarget } from '../utils/dom';
import {
  cloneSelection,
  decodeSelection,
  encodeSelection,
  selectionCenter,
} from '../utils/clipboard';
import type { Point } from '../utils/drawing';
import type { BoardElement, Operation } from '../types';
import { toast } from '../components/Toasts';

let internalCopy = '';
export function useBoardClipboard(
  boardId: string,
  userId: string,
  pointer: RefObject<Point | null>,
  send: (op: Operation) => void
) {
  const insert = useCallback(
    (source: BoardElement[], offset: Point) => {
      const store = useBoardStore.getState();
      if (!allows(store.role, 'editor')) {
        toast.error('Требуются права редактора');
        return;
      }
      if (!boardId || !userId || !store.ready || store.connection !== 'connected') {
        toast.error('Дождитесь подключения к доске');
        return;
      }
      const clones = cloneSelection(source, userId, offset);
      store.addElements(clones);
      store.pushHistory({ type: 'add', element: clones[0], elements: clones });
      store.setTool('select');
      store.setSelectedIds(clones.map((el) => el.id));
      clones.forEach((element) => send({ type: 'add', element }));
    },
    [boardId, userId, send]
  );
  const duplicate = useCallback(() => {
    if (!allows(useBoardStore.getState().role, useBoardStore.getState().permissions.export)) {
      toast.error('Копирование ограничено владельцем');
      return;
    }
    const store = useBoardStore.getState();
    const source = contents(store.elements, store.selectedIds);
    if (source.length)
      insert(source, { x: 24 / store.viewport.scale, y: 24 / store.viewport.scale });
  }, [insert]);
  useEffect(() => {
    const editable = (event: Event) =>
      isEditableTarget(event.target) || isEditableTarget(document.activeElement);
    const copy = (event: ClipboardEvent) => {
      if (editable(event) || !event.clipboardData) return;
      const store = useBoardStore.getState();
      const source = contents(store.elements, store.selectedIds);
      if (!source.length) return;
      if (!allows(store.role, store.permissions.export)) {
        event.preventDefault();
        toast.error('Копирование ограничено владельцем');
        return;
      }
      const text = encodeSelection(source);
      if (text.length > 4_000_000 || source.length > 100) {
        toast.error('Фрагмент слишком большой для буфера обмена');
        return;
      }
      internalCopy = text;
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    };
    const paste = (event: ClipboardEvent) => {
      if (
        event.defaultPrevented ||
        editable(event) ||
        !event.clipboardData ||
        Array.from(event.clipboardData.files).some((f) => f.type.startsWith('image/'))
      )
        return;
      try {
        const source = decodeSelection(event.clipboardData.getData('text/plain'));
        if (!source) return;
        event.preventDefault();
        const { viewport } = useBoardStore.getState();
        const center = selectionCenter(source);
        const screen = pointer.current ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        insert(source, {
          x: (screen.x - viewport.x) / viewport.scale - center.x,
          y: (screen.y - viewport.y) / viewport.scale - center.y,
        });
      } catch {
        toast.error('Не удалось вставить фрагмент доски');
      }
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        useBoardStore.getState().selectedIds.length &&
        !editable(event) &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'd'
      ) {
        event.preventDefault();
        duplicate();
      }
    };
    window.addEventListener('copy', copy);
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', keydown);
    };
  }, [duplicate, insert, pointer]);
  const copySelection = async () => {
    const s = useBoardStore.getState();
    if (!allows(s.role, s.permissions.export)) {
      toast.error('Копирование ограничено владельцем');
      return;
    }
    const source = contents(s.elements, s.selectedIds);
    const text = encodeSelection(source);
    if (source.length > 100 || text.length > 4_000_000) {
      toast.error('Фрагмент слишком большой для буфера обмена');
      return;
    }
    internalCopy = text;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.info('Копия доступна в меню этой вкладки');
    }
  };
  const pasteSelection = async (screen: Point) => {
    try {
      const data =
        (await navigator.clipboard?.readText().catch(() => internalCopy)) || internalCopy;
      const source = decodeSelection(data) ?? decodeSelection(internalCopy);
      if (!source) throw new Error();
      const c = selectionCenter(source),
        v = useBoardStore.getState().viewport;
      insert(source, { x: (screen.x - v.x) / v.scale - c.x, y: (screen.y - v.y) / v.scale - c.y });
    } catch {
      toast.info('Скопируйте объекты доски или воспользуйтесь Ctrl+V');
    }
  };
  return { duplicate, copySelection, pasteSelection };
}
