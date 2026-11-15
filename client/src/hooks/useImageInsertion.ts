import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { api } from '../api/client';
import { useBoardStore } from '../store/board';
import { isEditableTarget } from '../utils/dom';
import type { BoardElement } from '../types';
import type { Point } from '../utils/drawing';

export function clipboardImages(data: Pick<DataTransfer, 'items'>): File[] {
  return Array.from(data.items).filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile()).filter((file): file is File => file !== null);
}

export function imagePlacement(width: number, height: number, pointer: Point, viewport: { x: number; y: number; scale: number }) {
  const scale = Math.min(1, 300 / width);
  const w = width * scale, h = height * scale;
  return { x: (pointer.x - viewport.x) / viewport.scale - w / 2,
    y: (pointer.y - viewport.y) / viewport.scale - h / 2, width: w, height: h };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    image.src = src;
  });
}

async function prepareImage(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не удалось обработать изображение');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    // WebP retains transparency; browsers without an encoder return PNG.
    const imageUrl = canvas.toDataURL('image/webp', 0.85);
    if (imageUrl.length > 2 * 1024 * 1024) throw new Error('Картинка слишком большая. Выберите изображение поменьше.');
    return { imageUrl, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function useImageInsertion(boardId: string, userId: string, pointer: RefObject<Point | null>, inviteToken?: string) {
  const activeBoard = useRef<string | null>(boardId);
  useEffect(() => {
    activeBoard.current = boardId;
    return () => { activeBoard.current = null; };
  }, [boardId, userId]);
  const insertImage = useCallback(async (file: File, atPointer = false) => {
    if (!boardId || !userId) return;
    // Capture the position before decoding/uploading so subsequent motion cannot move the insertion.
    const viewport = useBoardStore.getState().viewport;
    const position = atPointer && pointer.current ? { ...pointer.current } : { x: innerWidth / 2, y: innerHeight / 2 };
    try {
      const image = await prepareImage(file);
      if (activeBoard.current !== boardId) return;
      const element: BoardElement = {
        id: `img-${crypto.randomUUID()}`, type: 'image',
        ...imagePlacement(image.width, image.height, position, viewport),
        imageUrl: image.imageUrl, color: '#000', strokeWidth: 0, zIndex: 5,
        createdBy: userId, version: 1, updatedAt: Date.now(),
      };
      const response = await api.post<{ element: BoardElement }>(`/boards/${boardId}/elements`, { element, inviteToken });
      const saved = response.data.element;
      if (activeBoard.current !== boardId) return;
      const store = useBoardStore.getState();
      store.addElement(saved);
      store.pushHistory({ type: 'add', element: saved });
      store.setTool('select');
      store.setSelected(saved.id);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось вставить картинку');
    }
  }, [boardId, userId, pointer, inviteToken]);

  useEffect(() => {
    if (!boardId || !userId) return;
    const paste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement) || !event.clipboardData) return;
      const images = clipboardImages(event.clipboardData);
      if (!images.length) return;
      event.preventDefault();
      void (async () => { for (const image of images) await insertImage(image, true); })();
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [boardId, userId, insertImage]);

  return insertImage;
}
