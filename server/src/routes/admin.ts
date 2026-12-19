import { uploadPolicySchema, uploadPolicySelect, uploadUsage } from '../services/uploadPolicy.js';
import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { apiLimiter } from '../middleware/rateLimit.js';
import { prisma } from '../prisma.js';
import { AccountError, isAdminUser } from '../services/account.js';
import { ACTIVE_TTL_MS, utcDay } from '../services/analytics.js';
import { config } from '../config.js';
import { evictBoard } from '../socket/boardStore.js';
import { logger } from '../logger.js';

const router = Router();
router.use(requireAuth, requireAdmin, apiLimiter);
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

export function disconnectAccount(io: Server | undefined, userId: string) {
  io?.to(`user:${userId}`).emit('account-disabled');
  io?.in(`user:${userId}`).disconnectSockets(true);
}

export function protectAdministrator(id: string) {
  if (id === config.ADMIN_USER_ID) throw new AccountError('ADMIN_PROTECTED', 'Единственного администратора нельзя блокировать или удалять', 403);
}

router.get('/overview', async (_req, res, next) => {
  try {
    const today = utcDay(new Date());
    const since = new Date(today.getTime() - 29 * 86400_000);
    const [users, boards, state, rows] = await Promise.all([
      prisma.user.count(), prisma.board.count(), prisma.analyticsState.findUnique({ where: { id: 'global' } }),
      prisma.analyticsDay.findMany({ where: { date: { gte: since } }, orderBy: { date: 'asc' } }),
    ]);
    const daily = new Map(rows.map((row) => [row.date.toISOString().slice(0, 10), row]));
    const series = [];
    const start = state ? Math.max(since.getTime(), utcDay(state.startedAt).getTime()) : today.getTime() + 1;
    for (let time = start; time <= today.getTime(); time += 86400_000) {
      const date = new Date(time).toISOString().slice(0, 10);
      const row = daily.get(date);
      series.push({ date, visits: row?.visits ?? 0, newVisitors: row?.newVisitors ?? 0, registrations: row?.registrations ?? 0 });
    }
    res.json({ users, boards, startedAt: state?.startedAt ?? null, series });
  } catch (error) { next(error); }
});

router.get('/online', async (_req, res, next) => {
  try {
    const cutoff = new Date(Date.now() - ACTIVE_TTL_MS);
    const users = await prisma.user.findMany({
      where: { blockedAt: null, presence: { some: { lastActive: { gte: cutoff } } } },
      select: { id: true, name: true, email: true, presence: { where: { lastActive: { gte: cutoff } }, select: { lastActive: true } } },
    });
    const active = users.filter((user) => user.presence.length > 0);
    res.json({ count: active.length, users: active.map(({ presence, ...user }) => ({ ...user,
      tabs: presence.length, lastActive: new Date(Math.max(...presence.map((tab) => tab.lastActive.getTime()))) })),
      activeWindowSeconds: ACTIVE_TTL_MS / 1000 });
  } catch (error) { next(error); }
});

const listSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1), q: z.string().trim().max(120).default('') });
router.get('/users', async (req, res, next) => {
  try {
    const { page, q } = listSchema.parse(req.query);
    const where = q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }] } : {};
    const [total, users] = await Promise.all([prisma.user.count({ where }), prisma.user.findMany({
      where, skip: (page - 1) * 25, take: 25, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true, name: true, email: true, createdAt: true, blockedAt: true, _count: { select: { boards: true } } },
    })]);
    res.json({ total, page, pageSize: 25, users: users.map((user) => ({ ...user, isAdmin: isAdminUser(user), boards: user._count.boards, _count: undefined })) });
  } catch (error) { next(error); }
});

router.get('/users/:id/limits', async (req, res, next) => {
  try {
    const policy = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: uploadPolicySelect,
    });
    if (!policy) throw new AccountError('USER_NOT_FOUND', 'Пользователь не найден', 404);
    res.json({ ...policy, usedBytes: await uploadUsage(prisma, req.params.id) });
  } catch (error) {
    next(error);
  }
});
router.patch('/users/:id/limits', async (req, res, next) => {
  try {
    const data = uploadPolicySchema.parse(req.body);
    const result = await prisma.user.updateMany({ where: { id: req.params.id }, data });
    if (!result.count) throw new AccountError('USER_NOT_FOUND', 'Пользователь не найден', 404);
    res.json({ ...data, usedBytes: await uploadUsage(prisma, req.params.id) });
  } catch (error) {
    next(error);
  }
});

router.patch('/users/:id/block', async (req, res, next) => {
  try {
    protectAdministrator(req.params.id);
    const { blocked } = z.object({ blocked: z.boolean() }).parse(req.body);
    const user = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${req.params.id} FOR UPDATE`;
      const existing = await tx.user.findUnique({ where: { id: req.params.id }, select: { id: true, blockedAt: true } });
      if (!existing) throw new AccountError('USER_NOT_FOUND', 'Пользователь не найден', 404);
      if (!!existing.blockedAt === blocked) return existing;
      const changed = await tx.user.update({ where: { id: existing.id }, data: blocked
        ? { blockedAt: new Date(), sessionVersion: { increment: 1 } } : { blockedAt: null }, select: { id: true, blockedAt: true } });
      if (blocked) await tx.presence.deleteMany({ where: { userId: existing.id } });
      return changed;
    });
    if (blocked) disconnectAccount(req.app.get('io') as Server | undefined, user.id);
    logger.info({ actorId: req.userId, userId: user.id, action: blocked ? 'block' : 'unblock' }, 'Admin account action');
    res.json({ user });
  } catch (error) { next(error); }
});

router.get('/users/:id/deletion-preview', async (req, res, next) => {
  try {
    protectAdministrator(req.params.id);
    const user = await prisma.user.findUnique({ where: { id: req.params.id },
      select: { id: true, name: true, email: true, _count: { select: { boards: true } } } });
    if (!user) throw new AccountError('USER_NOT_FOUND', 'Пользователь не найден', 404);
    res.json({ id: user.id, name: user.name, email: user.email, boards: user._count.boards });
  } catch (error) { next(error); }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    protectAdministrator(req.params.id);
    const body = z.object({ confirmEmail: z.string().email(), expectedBoards: z.number().int().nonnegative() }).parse(req.body);
    const deleted = await prisma.$transaction(async (tx) => {
      // Also serializes concurrent board creation through the owner foreign key.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${req.params.id} FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: req.params.id }, select: { id: true, email: true, boards: { select: { id: true } } } });
      if (!user) throw new AccountError('USER_NOT_FOUND', 'Пользователь не найден', 404);
      if (body.confirmEmail !== user.email || body.expectedBoards !== user.boards.length) {
        throw new AccountError('CONFIRMATION_CHANGED', 'Данные изменились или email не совпадает. Откройте подтверждение заново.', 409);
      }
      await tx.user.delete({ where: { id: user.id } });
      return user;
    });
    const io = req.app.get('io') as Server | undefined;
    disconnectAccount(io, deleted.id);
    for (const board of deleted.boards) {
      evictBoard(board.id);
      io?.to(board.id).emit('board-deleted', { boardId: board.id });
      io?.in(board.id).disconnectSockets(true);
    }
    logger.info({ actorId: req.userId, userId: deleted.id, boards: deleted.boards.length, action: 'delete' }, 'Admin account action');
    res.json({ ok: true, deletedBoards: deleted.boards.length });
  } catch (error) { next(error); }
});
export default router;
