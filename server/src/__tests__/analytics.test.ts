import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { recordVisit, recordRegistration, cleanupAnalytics, utcDay } from '../services/analytics.js';
import { prisma } from '../prisma.js';

const state = vi.hoisted(() => ({ visitors: new Map<string, any>(), days: new Map<string, any>(), presence: [] as any[], start: null as Date | null }));
vi.mock('../prisma.js', () => {
  const db: any = {
    analyticsState: { upsert: vi.fn(async () => { state.start ??= new Date(); return { id: 'global', startedAt: state.start }; }) },
    analyticsDay: { upsert: vi.fn(async ({ where, create, update }: any) => {
      const key = where.date.toISOString();
      const row = state.days.get(key);
      if (!row) state.days.set(key, { visits: 0, newVisitors: 0, registrations: 0, ...create });
      else for (const [field, operation] of Object.entries(update)) row[field] += (operation as any).increment;
      return state.days.get(key);
    }) },
    visitor: {
      createMany: vi.fn(async ({ data }: any) => {
        const row = data[0]; if (state.visitors.has(row.id)) return { count: 0 };
        state.visitors.set(row.id, { ...row }); return { count: 1 };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = state.visitors.get(where.id);
        if (row.lastSeen > where.lastSeen.lte) return { count: 0 };
        Object.assign(row, data); return { count: 1 };
      }),
      update: vi.fn(async ({ where, data }: any) => Object.assign(state.visitors.get(where.id), data)),
      deleteMany: vi.fn(async ({ where }: any) => {
        for (const [id, row] of state.visitors) if (row.lastSeen < where.lastSeen.lt) state.visitors.delete(id);
      }),
    },
    presence: { deleteMany: vi.fn(async ({ where }: any) => { state.presence = state.presence.filter((row) => row.lastActive >= where.lastActive.lt); }) },
  };
  db.$transaction = (callback: any) => callback(db);
  return { prisma: db };
});
const now = () => new Date();
const day = () => state.days.get(utcDay(now()).toISOString());
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime('2026-11-16T10:00:00Z');
  state.visitors.clear(); state.days.clear(); state.presence = []; state.start = null;
});
afterEach(() => vi.useRealTimers());

describe('minimal browser analytics', () => {
  it('deduplicates concurrent tabs of the same browser and counts distinct new browsers', async () => {
    await Promise.all([recordVisit('browser-1'), recordVisit('browser-1'), recordVisit('browser-1')]);
    expect(day()).toMatchObject({ visits: 1, newVisitors: 1, registrations: 0 });
    await recordVisit('browser-2');
    expect(day()).toMatchObject({ visits: 2, newVisitors: 2 });
    expect([...state.visitors.values()].every((row) => Object.keys(row).sort().join(',') === 'firstSeen,id,lastSeen,lastVisitAt')).toBe(true);
  });
  it('does not split continuous activity into a new visit every thirty minutes', async () => {
    await recordVisit('browser');
    for (let minute = 10; minute <= 60; minute += 10) {
      vi.setSystemTime(new Date(`2026-11-16T${minute === 60 ? '11:00' : `10:${String(minute).padStart(2, '0')}`}:00Z`));
      await recordVisit('browser');
    }
    expect(day()).toMatchObject({ visits: 1, newVisitors: 1 });
    vi.setSystemTime('2026-11-16T11:31:00Z');
    await Promise.all([recordVisit('browser'), recordVisit('browser')]);
    expect(day()).toMatchObject({ visits: 2, newVisitors: 1 });
  });
  it('keeps registrations independent from visitors and assigns events to UTC dates', async () => {
    await recordVisit('browser');
    await recordRegistration(prisma as any);
    expect(day()).toMatchObject({ visits: 1, newVisitors: 1, registrations: 1 });
    vi.setSystemTime('2026-11-17T00:01:00Z');
    await recordVisit('browser'); await recordRegistration(prisma as any);
    expect(day()).toMatchObject({ visits: 1, newVisitors: 0, registrations: 1 });
    expect(state.days.size).toBe(2);
    expect(state.start?.toISOString()).toBe('2026-11-16T10:00:00.000Z');
  });
  it('expires operational presence and old browser identifiers without deleting aggregate counts', async () => {
    await recordVisit('old-browser'); await recordVisit('fresh-browser');
    state.visitors.get('old-browser').lastSeen = new Date('2025-01-01');
    state.presence = [{ lastActive: new Date('2026-11-16T09:58:00Z') }, { lastActive: now() }];
    await cleanupAnalytics();
    expect(state.visitors.has('old-browser')).toBe(false);
    expect(state.visitors.has('fresh-browser')).toBe(true);
    expect(state.presence).toHaveLength(1);
    expect(day()).toMatchObject({ visits: 2, newVisitors: 2 });
  });
});
