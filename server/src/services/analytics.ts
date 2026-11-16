import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';

export const ACTIVE_TTL_MS = 90_000;
export const VISIT_GAP_MS = 30 * 60_000;
export const utcDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export async function analyticsStart(tx: Prisma.TransactionClient) {
  return tx.analyticsState.upsert({ where: { id: 'global' }, create: { id: 'global' }, update: {} });
}

export async function recordRegistration(tx: Prisma.TransactionClient, now = new Date()) {
  await analyticsStart(tx);
  const date = utcDay(now);
  await tx.analyticsDay.upsert({ where: { date }, create: { date, registrations: 1 }, update: { registrations: { increment: 1 } } });
}

export async function recordVisit(id: string, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    await analyticsStart(tx);
    // createMany/skipDuplicates and conditional UPDATE make concurrent tabs idempotent.
    const inserted = await tx.visitor.createMany({ data: [{ id, firstSeen: now, lastSeen: now, lastVisitAt: now }], skipDuplicates: true });
    const resumed = inserted.count ? { count: 0 } : await tx.visitor.updateMany({
      where: { id, lastSeen: { lte: new Date(now.getTime() - VISIT_GAP_MS) } },
      data: { lastVisitAt: now, lastSeen: now },
    });
    if (!inserted.count && !resumed.count) await tx.visitor.update({ where: { id }, data: { lastSeen: now } });
    if (inserted.count || resumed.count) {
      const date = utcDay(now);
      await tx.analyticsDay.upsert({ where: { date },
        create: { date, visits: 1, newVisitors: inserted.count },
        update: { visits: { increment: 1 }, newVisitors: { increment: inserted.count } },
      });
    }
  });
}

let lastCleanup = 0;
export async function cleanupAnalytics(now = new Date()) {
  if (now.getTime() - lastCleanup < 60_000) return;
  lastCleanup = now.getTime();
  await prisma.presence.deleteMany({ where: { lastActive: { lt: new Date(now.getTime() - ACTIVE_TTL_MS) } } });
  await prisma.visitor.deleteMany({ where: { lastSeen: { lt: new Date(now.getTime() - 180 * 86400_000) } } });
}
