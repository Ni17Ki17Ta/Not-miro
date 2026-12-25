import { settingsSchema } from './settingsSchema.js';
import { elementSchema, operationSchema } from './operationSchema.js';
import { isDeepStrictEqual } from 'node:util';
import type { FlipSide } from './widgetSchema.js';
import { prisma } from '../prisma.js';
import { logger } from '../logger.js';

export type ElementType =
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'image'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'polyline'
  | 'shape'
  | 'region'
  | 'compass'
  | 'widget';

export interface BoardElement {
  widget?: import('./widgetSchema.js').Widget;
  frameId?: string;
  id: string;
  type: ElementType;
  x: number;
  y: number;
  points?: number[];
  width?: number;
  height?: number;
  radius?: number;
  text?: string;
  color: string;
  strokeWidth: number;
  imageUrl?: string;
  zIndex?: number;
  locked?: boolean;
  createdBy: string;
  version: number;
  updatedAt: number;
}

type Settings = ReturnType<typeof settingsSchema.parse>;
export type Operation =
  | { type: 'settings'; settings: Settings }
  | { type: 'add'; element: BoardElement }
  | { type: 'update'; element: BoardElement; flipSide?: FlipSide }
  | { type: 'remove'; elementId: string; createdBy: string }
  | { type: 'clear'; byUserId: string };

interface BoardEntry {
  elements: Map<string, BoardElement>;
  settings?: Settings;
  saving?: Promise<void>;
  dirty: boolean;
  saveTimer: NodeJS.Timeout | null;
}

const activeBoards = new Map<string, BoardEntry>();

const SAVE_DEBOUNCE_MS = 500;

const loading = new Map<string, Promise<BoardEntry>>();
async function loadElements(boardId: string): Promise<BoardEntry> {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: { elements: true, settings: true },
  });

  const map = new Map<string, BoardElement>();
  const settings = settingsSchema.safeParse(board?.settings);
  const entry: BoardEntry = {
    elements: map,
    dirty: false,
    saveTimer: null,
    settings: settings.success ? settings.data : undefined,
  };
  if (!board) return entry;

  try {
    const parsed = JSON.parse(board.elements);
    if (Array.isArray(parsed)) {
      for (const el of parsed) {
        if (el && typeof el === 'object' && 'id' in el) {
          map.set(el.id, el as BoardElement);
        }
      }
    }
  } catch (err) {
    logger.error({ err, boardId }, 'Failed to parse elements from DB');
  }

  return entry;
}

export async function getBoardElements(boardId: string): Promise<BoardElement[]> {
  let entry = activeBoards.get(boardId);
  if (!entry) {
    const pending = loading.get(boardId) ?? loadElements(boardId);
    loading.set(boardId, pending);
    try {
      entry = await pending;
      if (loading.get(boardId) === pending) activeBoards.set(boardId, entry);
    } finally {
      if (loading.get(boardId) === pending) loading.delete(boardId);
    }
  }
  return Array.from(entry.elements.values());
}

function scheduleSave(boardId: string) {
  const entry = activeBoards.get(boardId);
  if (!entry) return;
  if (entry.saveTimer) return;

  entry.saveTimer = setTimeout(() => {
    entry.saveTimer = null;
    void saveNow(boardId);
  }, SAVE_DEBOUNCE_MS);
}

export function getBoardSettings(boardId: string) {
  return activeBoards.get(boardId)?.settings;
}

// A write that finishes late must never replace a newer snapshot.
export async function saveNow(boardId: string): Promise<void> {
  const entry = activeBoards.get(boardId);
  if (!entry) return;
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
    entry.saveTimer = null;
  }
  if (entry.saving) return entry.saving;
  entry.saving = (async () => {
    while (entry.dirty && activeBoards.get(boardId) === entry) {
      entry.dirty = false;
      try {
        await prisma.board.update({
          where: { id: boardId },
          data: {
            elements: JSON.stringify([...entry.elements.values()]),
            settings: entry.settings,
          },
        });
      } catch (err) {
        logger.error({ err, boardId }, 'Failed to save board');
        entry.dirty = true;
        if (activeBoards.get(boardId) === entry) scheduleSave(boardId);
        break;
      }
    }
  })().finally(() => {
    entry.saving = undefined;
  });
  return entry.saving;
}

export function applyOperation(
  boardId: string,
  op: Operation,
  userId: string,
  deferred = false,
  canRemoveOthers = false
): { ok: boolean; error?: string; operation?: Operation } {
  if (op?.type === 'settings') {
    const entry = activeBoards.get(boardId);
    if (!entry || !checkIsOwner(boardId, userId))
      return { ok: false, error: 'Только владелец может изменить оформление доски' };
    const parsed = settingsSchema.safeParse(op.settings);
    if (!parsed.success) return { ok: false, error: 'Некорректные настройки доски' };
    entry.settings = parsed.data;
    entry.dirty = true;
    if (!deferred) scheduleSave(boardId);
    return { ok: true, operation: { type: 'settings', settings: parsed.data } };
  }
  const parsed = operationSchema.safeParse(op);
  if (!parsed.success) return { ok: false, error: 'Invalid operation' };
  op = parsed.data;
  const entry = activeBoards.get(boardId);
  if (!entry) return { ok: false, error: 'Board not loaded' };

  const isOwner = checkIsOwner(boardId, userId);

  switch (op.type) {
    case 'add': {
      if (entry.elements.has(op.element.id)) return { ok: false, error: 'Element already exists' };
      const element: BoardElement = {
        ...op.element,
        createdBy: isOwner ? op.element.createdBy || userId : userId,
        version: 1,
        updatedAt: Date.now(),
      };
      entry.elements.set(element.id, element);
      break;
    }

    case 'update': {
      const existing = entry.elements.get(op.element.id);
      if (!existing) return { ok: false, error: 'Element not found' };
      if (!isOwner && existing.createdBy !== userId) {
        return { ok: false, error: 'Cannot edit other users elements' };
      }
      let next = op.element;
      if (existing.widget?.kind === 'flip' && existing.locked) {
        const unlocked = elementSchema.safeParse({
          ...existing, locked: false, version: next.version, updatedAt: next.updatedAt,
        });
        if (op.flipSide || !unlocked.success ||
          !isDeepStrictEqual(JSON.parse(JSON.stringify(unlocked.data)), JSON.parse(JSON.stringify(next))))
          return { ok: false, error: 'Сначала разблокируйте карточку' };
      }
      if (op.flipSide) {
        if (existing.widget?.kind !== 'flip' || next.widget?.kind !== 'flip')
          return { ok: false, error: 'Карточка не найдена' };
        const side = op.flipSide;
        const field = side === 'front' ? 'frontRich' : 'backRich';
        next = {
          ...existing,
          widget: { ...existing.widget, [side]: next.widget[side], [field]: next.widget[field] },
        };
      }
      entry.elements.set(op.element.id, {
        ...existing,
        ...next,
        createdBy: existing.createdBy,
        version: existing.version + 1,
        updatedAt: Date.now(),
      });
      break;
    }

    case 'remove': {
      const existing = entry.elements.get(op.elementId);
      if (!existing) return { ok: true };
      if (existing.locked && existing.widget?.kind === 'flip')
        return { ok: false, error: 'Сначала разблокируйте карточку' };
      if (!isOwner && !canRemoveOthers && existing.createdBy !== userId) {
        return { ok: false, error: 'Cannot delete other users elements' };
      }
      entry.elements.delete(op.elementId);
      break;
    }

    case 'clear': {
      if (!isOwner) {
        return { ok: false, error: 'Only owner can clear board' };
      }
      entry.elements.clear();
      break;
    }
  }

  entry.dirty = true;

  // ВАЖНО: для картинок сохраняем сразу, без debounce.
  // Иначе при быстром закрытии вкладки картинка теряется.
  if (deferred) {
    /* The batch schedules a save after validation. */
  } else if (op.type === 'add' && op.element.type === 'image') {
    void saveNow(boardId);
  } else {
    scheduleSave(boardId);
  }

  const operation: Operation =
    op.type === 'add' || op.type === 'update'
      ? { type: op.type, element: entry.elements.get(op.element.id)! }
      : op;
  return { ok: true, operation };
}

export function applyBatch(
  boardId: string,
  operations: unknown,
  userId: string,
  canRemoveOthers = false
): Operation[] | null {
  const entry = activeBoards.get(boardId);
  if (!entry || !Array.isArray(operations) || !operations.length || operations.length > 300)
    return null;
  const before = { elements: entry.elements, settings: entry.settings, dirty: entry.dirty };
  entry.elements = new Map(entry.elements);
  const applied: Operation[] = [];
  for (const candidate of operations) {
    const result = applyOperation(boardId, candidate, userId, true, canRemoveOthers);
    if (!result.ok) {
      Object.assign(entry, before);
      return null;
    }
    if (result.operation) applied.push(result.operation);
  }
  scheduleSave(boardId);
  return applied;
}

const ownerCache = new Map<string, string>();

export function setBoardOwner(boardId: string, ownerId: string) {
  ownerCache.set(boardId, ownerId);
}

function checkIsOwner(boardId: string, userId: string): boolean {
  return ownerCache.get(boardId) === userId;
}

export function evictBoard(boardId: string) {
  const entry = activeBoards.get(boardId);
  if (entry?.saveTimer) clearTimeout(entry.saveTimer);
  loading.delete(boardId);
  activeBoards.delete(boardId);
  ownerCache.delete(boardId);
}
