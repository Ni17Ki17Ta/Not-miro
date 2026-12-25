import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { BoardError, checkBoardAccess, getBoardByInviteToken } from '../services/boards.js';
import { allows, permissionsSchema, roleSchema } from '../services/accessPolicy.js';
import { actionSchema, changeTimer, collaboration } from '../services/collaborationState.js';
import { refreshBoardSessions } from '../socket/access.js';
import { getBoardElements, getBoardSettings } from '../socket/boardStore.js';
import { pollAction } from '../services/pollSchema.js';
import { changePoll, listPolls } from '../services/polls.js';

const router = Router();
const token = (req: Request) =>
  typeof req.query.invite === 'string' ? req.query.invite : undefined;
const socketServer = (req: Request) => req.app.get('io') as Server | undefined;
const broadcast = (req: Request, event: string, data: unknown) =>
  socketServer(req)?.to(req.params.id).emit(event, data);
type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const run = (fn: Handler) => (req: Request, res: Response, next: NextFunction) =>
  void fn(req, res, next).catch(next);
const guarded = (req: Request) => checkBoardAccess(req.params.id, req.userId, token(req));
async function assertOwner(req: Request) {
  const access = await guarded(req);
  if (!access.isOwner) throw new BoardError('FORBIDDEN', 'Требуются права владельца', 403);
  return access;
}
router.get(
  '/public/:token',
  (req, res, next) => {
    if (req.query.open === '1' && req.headers.authorization)
      return void requireAuth(req, res, next);
    next();
  },
  run(async (req, res) => {
    const board = await getBoardByInviteToken(req.params.token, req.userId, {
      viewerOnly: true,
      record: req.query.open === '1',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      board: {
        ...board,
        elements: await getBoardElements(board.id),
        settings: getBoardSettings(board.id),
      },
    });
  })
);
router.get(
  '/:id/access',
  requireAuth,
  run(async (req, res) => {
    const { board, role, permissions } = await guarded(req);
    const members =
      role === 'owner'
        ? await prisma.boardMember.findMany({
            where: { boardId: board.id },
            select: {
              role: true,
              user: { select: { id: true, name: true, email: true } },
            },
          })
        : [];
    res.json({
      role,
      permissions,
      publicRole: board.publicRole ?? 'legacy',
      inviteToken: role === 'owner' ? board.inviteToken : undefined,
      members,
      stats:
        role === 'owner'
          ? {
              invited: members.length,
              linkVisitors: await prisma.boardLinkVisit.count({
                where: { boardId: board.id, token: board.inviteToken },
              }),
              linkSince: board.linkStatsSince,
            }
          : undefined,
    });
  })
);
router.patch(
  '/:id/access',
  requireAuth,
  run(async (req, res) => {
    await assertOwner(req);
    const input = z
      .object({
        publicRole: z.enum(['none', 'viewer', 'commenter', 'editor']).optional(),
        permissions: permissionsSchema.optional(),
      })
      .parse(req.body);
    const updated = await prisma.board.update({
      where: { id: req.params.id },
      data: {
        ...input,
        // Rotate the public token when changing how a link grants access.
        ...(input.publicRole && {
          inviteToken: randomUUID(),
          linkStatsSince: new Date(),
          inviteExpiresAt: new Date('2099-01-01'),
        }),
      },
      select: { permissions: true, publicRole: true, inviteToken: true },
    });
    await refreshBoardSessions(socketServer(req), req.params.id);
    res.json(updated);
  })
);
router.put(
  '/:id/members',
  requireAuth,
  run(async (req, res) => {
    const { board } = await assertOwner(req);
    const { query, role } = z
      .object({ query: z.string().trim().min(1).max(254), role: roleSchema })
      .parse(req.body);
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { email: { equals: query.toLowerCase(), mode: 'insensitive' } },
          { name: { equals: query, mode: 'insensitive' } },
          { id: query },
        ],
        blockedAt: null,
      },
      take: 2,
      select: { id: true, name: true, email: true },
    });
    if (users.length !== 1)
      throw new BoardError(
        'USER_NOT_FOUND',
        'Пользователь не найден однозначно. Укажите точный email.',
        404
      );
    const user = users[0];
    if (user.id === board.ownerId)
      throw new BoardError('OWNER', 'Роль владельца изменить нельзя', 409);
    await prisma.boardMember.upsert({
      where: { boardId_userId: { boardId: board.id, userId: user.id } },
      create: { boardId: board.id, userId: user.id, role },
      update: { role },
    });
    await refreshBoardSessions(socketServer(req), req.params.id);
    res.json({ user, role });
  })
);
router.delete(
  '/:id/members/:userId',
  requireAuth,
  run(async (req, res) => {
    await assertOwner(req);
    await prisma.boardMember.deleteMany({
      where: { boardId: req.params.id, userId: req.params.userId },
    });
    await refreshBoardSessions(socketServer(req), req.params.id);
    res.json({ ok: true });
  })
);
router.get(
  '/:id/snapshot',
  requireAuth,
  run(async (req, res) => {
    const access = await guarded(req);
    if (!allows(access.role, access.permissions.export))
      throw new BoardError('FORBIDDEN', 'Экспорт ограничен владельцем', 403);
    res.json({
      elements: await getBoardElements(req.params.id),
      settings: getBoardSettings(req.params.id),
    });
  })
);
router.get(
  '/:id/cover',
  requireAuth,
  run(async (req, res) => {
    const { board } = await guarded(req);
    const elements = await getBoardElements(board.id);
    const frame = elements.find(
      (el) => el.id === board.coverFrameId && el.widget?.kind === 'frame'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      frame,
      elements: frame ? [frame, ...elements.filter((el) => el.frameId === frame.id)] : [],
    });
  })
);
router.patch(
  '/:id/cover',
  requireAuth,
  run(async (req, res) => {
    await assertOwner(req);
    const { frameId } = z.object({ frameId: z.string().max(128) }).parse(req.body);
    const el = (await getBoardElements(req.params.id)).find(
      (e) => e.id === frameId && e.widget?.kind === 'frame'
    );
    if (!el) throw new BoardError('FRAME_NOT_FOUND', 'Фрейм не найден', 404);
    await prisma.board.update({ where: { id: req.params.id }, data: { coverFrameId: frameId } });
    res.json({ ok: true });
  })
);
router.get(
  '/:id/activity',
  requireAuth,
  run(async (req, res) => {
    const { board } = await guarded(req);
    const data = collaboration(board.collaboration);
    const ids = [...new Set(data.threads.flatMap((t) => t.messages.map((m) => m.userId)))];
    const names = new Map(
      (
        await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      ).map((u) => [u.id, u.name])
    );
    const threads = data.threads.map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({ ...m, name: names.get(m.userId) ?? m.name })),
    }));
    res.json({ ...data, threads });
  })
);
router.post(
  '/:id/activity',
  requireAuth,
  run(async (req, res) => {
    const access = await guarded(req),
      action = actionSchema.parse(req.body),
      user = req.userId!;
    const min =
      action.type === 'timer'
        ? access.permissions.timer
        : action.type === 'note'
          ? 'editor'
          : 'commenter';
    if (!allows(access.role, min)) throw new BoardError('FORBIDDEN', 'Недостаточно прав', 403);
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Board" WHERE id = ${access.board.id} FOR UPDATE`;
      const current = await tx.board.findUniqueOrThrow({
        where: { id: access.board.id },
        select: { collaboration: true },
      });
      const data = collaboration(current.collaboration);
      const now = Date.now();
      const message = (text: string) => ({
        id: randomUUID(),
        userId: user,
        name: req.userName ?? 'Участник',
        text,
        createdAt: now,
      });
      if (action.type === 'note') data.note = action.text;
      else if (action.type === 'timer')
        data.timer = changeTimer(data.timer, action.action, action.seconds, now);
      else if (action.type === 'comment') {
        if (data.threads.length >= 500)
          throw new BoardError('COMMENT_LIMIT', 'Достигнут лимит комментариев', 409);
        data.threads.push({
          id: randomUUID(),
          elementId: action.elementId,
          point: action.point,
          resolved: false,
          messages: [message(action.text)],
        });
      } else {
        const thread = data.threads.find((t) => t.id === action.threadId);
        if (!thread) throw new BoardError('COMMENT_NOT_FOUND', 'Ветка не найдена', 404);
        if (action.type === 'resolve') {
          if (!allows(access.role, 'editor') && thread.messages[0]?.userId !== user)
            throw new BoardError('FORBIDDEN', 'Закрыть ветку может автор или редактор', 403);
          thread.resolved = action.resolved;
        } else {
          if (thread.resolved || thread.messages.length >= 100)
            throw new BoardError(
              'COMMENT_CLOSED',
              'Ветка закрыта или достигла лимита ответов',
              409
            );
          thread.messages.push(message(action.text));
        }
      }
      await tx.board.update({
        where: { id: access.board.id },
        data: { collaboration: JSON.parse(JSON.stringify(data)) },
      });
      return data;
    });
    broadcast(req, 'board-activity', { boardId: access.board.id });
    res.json(changed);
  })
);
router.get(
  '/:id/polls',
  requireAuth,
  run(async (req, res) => {
    const { board, role, permissions } = await guarded(req);
    if (!allows(role, permissions.vote) && !allows(role, permissions.managePolls))
      throw new BoardError('FORBIDDEN', 'Доступ к голосованиям ограничен владельцем', 403);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await listPolls(board.id, req.userId!));
  }),
);
router.post(
  '/:id/polls',
  requireAuth,
  run(async (req, res) => {
    const access = await guarded(req);
    const changed = await changePoll(access, req.userId!, pollAction.parse(req.body));
    if (changed) broadcast(req, 'board-polls', { boardId: access.board.id });
    res.json({ ok: true });
  }),
);
export default router;
