import { reserveInlineUploads } from '../services/uploadPolicy.js';
import { AccountError } from '../services/account.js';
import { operationSchema } from './operationSchema.js';
import { diceDuration, wheelDuration } from './gameTiming.js';
import { randomInt } from 'node:crypto';
import {
  allows,
  defaultPermissions,
  type BoardRole,
  type Permissions,
} from '../services/accessPolicy.js';
import { reactionSchema } from '../services/collaborationState.js';
import type { Server, Socket } from 'socket.io';
import { logger } from '../logger.js';
import { checkBoardAccess } from '../services/boards.js';
import {
  getBoardElements,
  getBoardSettings,
  applyOperation,
  applyBatch,
  setBoardOwner,
  saveNow,
  type Operation,
} from './boardStore.js';

interface JoinBoardData {
  boardId: string;
  inviteToken?: string;
}

interface CursorMoveData {
  x: number;
  y: number;
}

interface AuthSocket extends Socket {
  userId?: string;
  userName?: string;
  boardId?: string;
  isOwner?: boolean;
  role?: BoardRole;
  rules?: Permissions;
  inviteToken?: string;
  lastReaction?: number;
  cursorColor?: string;
}

const CURSOR_COLORS = [
  '#e74c3c',
  '#3498db',
  '#2ecc71',
  '#f39c12',
  '#9b59b6',
  '#1abc9c',
  '#e67e22',
  '#34495e',
];

let colorCounter = 0;
function nextColor(): string {
  const color = CURSOR_COLORS[colorCounter % CURSOR_COLORS.length];
  colorCounter++;
  return color;
}

export function setupHandlers(io: Server): void {
  io.on('connection', (socket: AuthSocket) => {
    socket.cursorColor = nextColor();
    logger.info({ socketId: socket.id, userId: socket.userId }, 'Socket connected');

    socket.on('join-board', async (data: JoinBoardData, ack?: (res: unknown) => void) => {
      try {
        if (!socket.userId) {
          socket.emit('error-msg', { code: 'NO_AUTH', message: 'Нет авторизации' });
          return;
        }
        if (!data?.boardId) {
          socket.emit('error-msg', { code: 'NO_BOARD_ID', message: 'Не указан boardId' });
          return;
        }

        const { isOwner, board, role, permissions } = await checkBoardAccess(
          data.boardId,
          socket.userId,
          data.inviteToken
        );

        if (socket.boardId && socket.boardId !== data.boardId) {
          socket.leave(socket.boardId);
          socket.to(socket.boardId).emit('user-left', {
            socketId: socket.id,
            userName: socket.userName,
          });
        }

        socket.join(data.boardId);
        socket.boardId = data.boardId;
        socket.isOwner = isOwner;
        socket.role = role ?? (isOwner ? 'owner' : 'editor');
        socket.rules = permissions ?? defaultPermissions;
        socket.inviteToken = data.inviteToken;

        setBoardOwner(data.boardId, board.ownerId);

        const elements = await getBoardElements(data.boardId);
        socket.emit('board-state', {
          elements,
          isOwner,
          settings: getBoardSettings(data.boardId),
          role: socket.role,
          permissions: socket.rules,
        });

        socket.to(data.boardId).emit('user-joined', {
          socketId: socket.id,
          userName: socket.userName,
          color: socket.cursorColor,
        });

        const roomSockets = await io.in(data.boardId).fetchSockets();
        const participants = roomSockets
          .filter((s) => s.id !== socket.id)
          .map((s) => {
            const remote = s as unknown as AuthSocket;
            return {
              socketId: s.id,
              userName: remote.userName,
              color: remote.cursorColor,
            };
          });
        socket.emit('participants', participants);

        logger.info({ socketId: socket.id, boardId: data.boardId, isOwner }, 'User joined board');
        ack?.({ ok: true, isOwner });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось войти на доску';
        socket.emit('error-msg', { code: 'JOIN_FAILED', message });
        ack?.({ ok: false, error: message });
        logger.warn({ err, socketId: socket.id }, 'Join board failed');
      }
    });

    const resync = (message?: string) => {
      const id = socket.boardId;
      if (!id) return;
      socket.emit('error-msg', {
        code: 'OP_REJECTED',
        message: message ?? 'Операция отклонена. Доска обновлена с сервера.',
      });
      void getBoardElements(id).then((elements) => {
        if (socket.boardId === id)
          socket.emit('board-state', {
            elements,
            isOwner: socket.isOwner,
            settings: getBoardSettings(id),
            role: socket.role,
            permissions: socket.rules,
          });
      });
    };
    const edit = async (ops: Operation[], batch: boolean) => {
      const boardId = socket.boardId,
        userId = socket.userId;
      if (!boardId || !userId || !ops.length || ops.length > 300) return;
      try {
        const access = await checkBoardAccess(boardId, userId, socket.inviteToken);
        if (!socket.connected || socket.boardId !== boardId || !socket.rooms.has(boardId)) return;
        const role = access.role ?? (access.isOwner ? 'owner' : 'editor'),
          rules = access.permissions ?? defaultPermissions;
        const elements = new Map((await getBoardElements(boardId)).map((e) => [e.id, e]));
        if (!socket.connected || socket.boardId !== boardId || !socket.rooms.has(boardId)) return;
        if (!allows(role, 'editor')) {
          resync();
          return;
        }
        for (const op of ops) {
          if (!op || typeof op !== 'object') {
            resync();
            return;
          }
          if (op.type === 'add' || op.type === 'update' || op.type === 'remove') {
            const id = op.type === 'remove' ? op.elementId : op.element?.id;
            const prev = elements.get(id);
            const next = op.type === 'remove' ? undefined : op.element;
            if (
              op.type === 'remove' &&
              prev &&
              prev.createdBy !== userId &&
              !allows(role, rules.removeOthers)
            ) {
              resync();
              return;
            }
            if (
              next &&
              (next.locked ?? false) !== (prev?.locked ?? false) &&
              !allows(role, rules.lock)
            ) {
              resync();
              return;
            }
            const hidden = (e: typeof prev) => e?.widget?.kind === 'frame' && e.widget.hidden;
            if (next && !!hidden(next) !== !!hidden(prev) && !allows(role, rules.hideFrames)) {
              resync();
              return;
            }
          }
        }
        const images = ops.flatMap((op) =>
          (op.type === 'add' || op.type === 'update') &&
          op.element.imageUrl &&
          op.element.imageUrl !== elements.get(op.element.id)?.imageUrl
            ? [op]
            : [],
        );
        if (images.length) {
          if (!images.every((op) => operationSchema.safeParse(op).success)) {
            resync();
            return;
          }
          try {
            await reserveInlineUploads(
              boardId,
              userId,
              images.map((op) => op.element.imageUrl!),
            );
          } catch (error) {
            if (error instanceof AccountError) {
              resync(error.message);
              return;
            }
            throw error;
          }
          if (!socket.connected || socket.boardId !== boardId || !socket.rooms.has(boardId)) return;
        }
        const elevated = allows(role, rules.removeOthers);
        if (batch) {
          const applied = applyBatch(boardId, ops, userId, elevated);
          if (!applied) {
            resync();
            return;
          }
          socket.to(boardId).emit('board-batch', applied);
          if (ops.some((op) => op.type === 'update' && op.flipSide))
            socket.emit('board-batch', applied);
        } else {
          const result = applyOperation(boardId, ops[0], userId, false, elevated);
          if (!result.ok) {
            resync(result.error);
            return;
          }
          if (result.operation) {
            socket.to(boardId).emit('board-operation', result.operation);
            if (ops[0].type === 'update' && ops[0].flipSide)
              socket.emit('board-operation', result.operation);
          }
        }
      } catch {
        if (socket.boardId !== boardId) return;
        socket.leave(boardId);
        socket.boardId = undefined;
        socket.emit('board-access-denied', { boardId });
      }
    };
    let edits = Promise.resolve();
    socket.on('board-operation', (op: Operation) => {
      edits = edits.then(() => edit([op], false));
    });
    socket.on('board-batch', (ops) => {
      if (Array.isArray(ops)) edits = edits.then(() => edit(ops, true));
    });
    socket.on('roll-widget', (id: unknown) => {
      if (typeof id !== 'string' || id.length > 128) return;
      edits = edits.then(async () => {
        const boardId = socket.boardId,
          userId = socket.userId;
        if (!boardId || !userId) return;
        try {
          const access = await checkBoardAccess(boardId, userId, socket.inviteToken);
          if (!allows(access.role, 'editor')) return;
          const el = (await getBoardElements(boardId)).find((item) => item.id === id);
          const data = el?.widget;
          if (
            !el ||
            el.locked ||
            !data ||
            (data.kind !== 'dice' && data.kind !== 'wheel') ||
            (!access.isOwner && el.createdBy !== userId) ||
            socket.boardId !== boardId ||
            !socket.rooms.has(boardId)
          )
            return;
          const now = Date.now();
          if (now - data.rolledAt < (data.kind === 'dice' ? diceDuration : wheelDuration)) return;
          const result =
            data.kind === 'dice' ? randomInt(1, data.sides + 1) : randomInt(data.choices.length);
          const update = applyOperation(
            boardId,
            {
              type: 'update',
              element: {
                ...el,
                widget: {
                  ...data,
                  ...(data.kind === 'dice' ? { previousResult: data.result } : {}),
                  result,
                  rolledAt: now,
                },
              },
            },
            userId
          );
          if (update.ok && update.operation) {
            socket.to(boardId).emit('board-operation', update.operation);
            socket.emit('widget-rolled', { before: el, operation: update.operation });
          }
        } catch {
          resync();
        }
      });
    });
    socket.on('board-reaction', (data) => {
      if (
        !socket.boardId ||
        !socket.userId ||
        !socket.rooms.has(socket.boardId) ||
        Date.now() - (socket.lastReaction ?? 0) < 400
      )
        return;
      const parsed = reactionSchema.safeParse(data);
      if (!parsed.success) return;
      socket.lastReaction = Date.now();
      io.in(socket.boardId).emit('board-reaction', { ...parsed.data, userName: socket.userName });
    });

    // Принудительное сохранение перед закрытием вкладки
    socket.on('save-now', async () => {
      if (!socket.boardId) return;
      await saveNow(socket.boardId);
      logger.info({ boardId: socket.boardId }, 'Board saved (save-now)');
    });

    socket.on('cursor-move', (data: CursorMoveData) => {
      if (!socket.boardId || !socket.rooms.has(socket.boardId)) return;
      if (typeof data?.x !== 'number' || typeof data?.y !== 'number') return;

      socket.to(socket.boardId).emit('cursor-move', {
        socketId: socket.id,
        userName: socket.userName,
        color: socket.cursorColor,
        x: data.x,
        y: data.y,
      });
    });

    socket.on('leave-board', () => {
      if (!socket.boardId) return;
      const boardId = socket.boardId;
      socket.leave(boardId);
      socket.to(boardId).emit('user-left', {
        socketId: socket.id,
        userName: socket.userName,
      });
      socket.boardId = undefined;
      socket.isOwner = undefined;
    });

    socket.on('disconnect', (reason) => {
      if (socket.boardId) {
        socket.to(socket.boardId).emit('user-left', {
          socketId: socket.id,
          userName: socket.userName,
        });
      }
      logger.info({ socketId: socket.id, reason }, 'Socket disconnected');
    });
  });
}
