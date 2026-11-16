import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import bcrypt from 'bcryptjs';
import adminRouter from '../routes/admin.js';
import authRouter from '../routes/auth.js';
import boardsRouter from '../routes/boards.js';
import analyticsRouter from '../routes/analytics.js';
import { setupSocket } from '../socket/index.js';
import { errorHandler } from '../middleware/error.js';
import { generateAccessToken, generateRefreshToken } from '../services/tokens.js';
import { isAdminUser } from '../services/account.js';
import { config } from '../config.js';
import { getBoardElements, evictBoard } from '../socket/boardStore.js';

const state = vi.hoisted(() => ({ users: new Map<string, any>(), boards: new Map<string, any>(), presence: [] as any[],
  adminId: '11111111-1111-4111-8111-111111111111', userId: '22222222-2222-4222-8222-222222222222' }));
vi.mock('../config.js', () => ({ config: { JWT_SECRET: 'test-access-secret-that-is-not-a-real-key', REFRESH_SECRET: 'test-refresh-secret-that-is-not-a-real-key',
  NODE_ENV: 'test', ADMIN_EMAIL: 'admin@example.com', ADMIN_USER_ID: state.adminId } }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../prisma.js', () => {
  const eligible = (user: any, where: any = {}) => {
    if (where.blockedAt === null && user.blockedAt) return false;
    if (where.presence?.some && !state.presence.some((p) => p.userId === user.id && p.lastActive >= where.presence.some.lastActive.gte)) return false;
    return true;
  };
  const project = (user: any, select: any) => {
    if (!user) return null;
    if (!select) return { ...user };
    const result: any = {};
    for (const [key, value] of Object.entries(select)) {
      if (value === true) result[key] = user[key];
      if (key === '_count') result._count = { boards: [...state.boards.values()].filter((b) => b.ownerId === user.id).length };
      if (key === 'boards') result.boards = [...state.boards.values()].filter((b) => b.ownerId === user.id).map(({ id }) => ({ id }));
      if (key === 'presence') result.presence = state.presence.filter((p) => p.userId === user.id && p.lastActive >= (value as any).where.lastActive.gte).map(({ lastActive }) => ({ lastActive }));
    }
    return result;
  };
  const db: any = {
    user: {
      findUnique: vi.fn(async ({ where, select }: any) => project(where.id ? state.users.get(where.id) : [...state.users.values()].find((u) => u.email === where.email), select)),
      findMany: vi.fn(async ({ where, select }: any) => [...state.users.values()].filter((u) => eligible(u, where)).map((u) => project(u, select))),
      count: vi.fn(async () => state.users.size),
      update: vi.fn(async ({ where, data, select }: any) => {
        const user = state.users.get(where.id);
        if ('blockedAt' in data) user.blockedAt = data.blockedAt;
        if (data.sessionVersion) user.sessionVersion += data.sessionVersion.increment;
        return project(user, select);
      }),
      delete: vi.fn(async ({ where }: any) => {
        state.users.delete(where.id);
        for (const [id, board] of state.boards) if (board.ownerId === where.id) state.boards.delete(id);
        state.presence = state.presence.filter((p) => p.userId !== where.id);
      }),
      create: vi.fn(async ({ data, select }: any) => {
        const user = { ...data, id: '33333333-3333-4333-8333-333333333333', sessionVersion: 0, blockedAt: null, createdAt: new Date() };
        state.users.set(user.id, user); return project(user, select);
      }),
    },
    board: {
      findUnique: vi.fn(async ({ where }: any) => state.boards.get(where.id) || null),
      findMany: vi.fn(async ({ where }: any) => [...state.boards.values()].filter((b) => b.ownerId === where.ownerId)),
      count: vi.fn(async () => state.boards.size), update: vi.fn(async () => ({})),
    },
    presence: {
      deleteMany: vi.fn(async ({ where }: any) => { state.presence = state.presence.filter((p) => where.userId ? p.userId !== where.userId : p.lastActive >= where.lastActive.lt); return { count: 1 }; }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const old = state.presence.find((p) => p.userId === where.userId_tabId.userId && p.tabId === where.userId_tabId.tabId);
        if (old) Object.assign(old, update); else state.presence.push(create);
      }),
    },
    analyticsState: {
      findUnique: vi.fn(async () => ({ id: 'global', startedAt: new Date(Date.now() - 2 * 86400_000) })),
      upsert: vi.fn(async () => ({ id: 'global', startedAt: new Date() })),
    },
    analyticsDay: { findMany: vi.fn(async () => []), upsert: vi.fn(async () => ({})) },
    $queryRaw: vi.fn(async () => []),
  };
  db.$transaction = vi.fn(async (callback: any) => callback(db));
  return { prisma: db };
});

let server: http.Server;
let io: Server;
let base: string;
const sockets: Socket[] = [];
const token = (id: string, version = 0) => generateAccessToken(id, 'Test', version);
const password = bcrypt.hashSync('test-password', 4);

beforeAll(async () => {
  const app = express(); server = http.createServer(app); io = new Server(server);
  app.set('io', io); app.use(express.json(), cookieParser());
  app.use('/api/admin', adminRouter); app.use('/api/auth', authRouter); app.use('/api/boards', boardsRouter); app.use('/api/analytics', analyticsRouter);
  app.use(errorHandler); setupSocket(io);
  server.listen(0, '127.0.0.1'); await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  state.users.clear(); state.boards.clear(); state.presence = [];
  for (const [id, email] of [[state.adminId, 'admin@example.com'], [state.userId, 'user@example.com']]) {
    state.users.set(id, { id, email, name: email.split('@')[0], password, blockedAt: null, sessionVersion: 0, createdAt: new Date() });
  }
  state.boards.set('board', { id: 'board', title: 'Test', ownerId: state.userId, elements: '[]', inviteToken: 'invite', inviteExpiresAt: new Date('2099-01-01') });
});
afterEach(() => { sockets.splice(0).forEach((socket) => socket.disconnect()); evictBoard('board'); });
afterAll(async () => { await new Promise<void>((resolve) => io.close(() => resolve())); });

async function request(path: string, method = 'GET', body?: unknown, id: string | null = state.adminId, version = 0) {
  return fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(id ? { Authorization: `Bearer ${token(id, version)}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function socketForUser() {
  const socket = connect(base, { auth: { token: token(state.userId) }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
  return socket;
}

describe('administrator boundary', () => {
  it('requires both a pinned existing ID and matching email; email alone is never a role', () => {
    expect(isAdminUser({ id: state.adminId, email: 'admin@example.com' })).toBe(true);
    expect(isAdminUser({ id: state.userId, email: 'admin@example.com' })).toBe(false);
    expect(isAdminUser({ id: state.adminId, email: 'other@example.com' })).toBe(false);
  });
  it('leaves administrator access disabled until the existing account ID is explicitly pinned', async () => {
    const pinned = config.ADMIN_USER_ID;
    config.ADMIN_USER_ID = '';
    try {
      expect(isAdminUser({ id: state.adminId, email: 'admin@example.com' })).toBe(false);
      expect((await request('/admin/overview')).status).toBe(403);
    } finally { config.ADMIN_USER_ID = pinned; }
  });
  it.each([
    ['/admin/overview', 'GET'], ['/admin/online', 'GET'], ['/admin/users', 'GET'],
    [`/admin/users/${state.adminId}/deletion-preview`, 'GET'], [`/admin/users/${state.adminId}/block`, 'PATCH'], [`/admin/users/${state.adminId}`, 'DELETE'],
  ])('denies ordinary users at %s %s on the server', async (path, method) => {
    expect((await request(path, method, method === 'GET' ? undefined : {}, state.userId)).status).toBe(403);
  });
  it('requires authentication and omits password hashes and session internals from lists', async () => {
    expect((await request('/admin/users', 'GET', undefined, null)).status).toBe(401);
    const response = await request('/admin/users');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('admin@example.com');
    expect(text).not.toContain('password'); expect(text).not.toContain(password); expect(text).not.toContain('sessionVersion');
  });
  it('never blocks or deletes the sole administrator', async () => {
    expect((await request(`/admin/users/${state.adminId}/block`, 'PATCH', { blocked: true })).status).toBe(403);
    expect((await request(`/admin/users/${state.adminId}`, 'DELETE', { confirmEmail: 'admin@example.com', expectedBoards: 0 })).status).toBe(403);
    expect(state.users.get(state.adminId).blockedAt).toBe(null);
  });
  it('a newly registered account with the configured email still does not become administrator', async () => {
    state.users.delete(state.adminId);
    const response = await request('/auth/register', 'POST', { email: 'admin@example.com', name: 'New', password: 'test-password', isAdmin: true }, null);
    expect(response.status).toBe(201);
    const data = await response.json();
    expect(data.user.isAdmin).toBe(false);
    expect(isAdminUser(data.user)).toBe(false);
  });
});

describe('blocking and live session revocation', () => {
  it('blocks access and refresh immediately; old tokens remain revoked after unblocking', async () => {
    expect((await request(`/admin/users/${state.userId}/block`, 'PATCH', { blocked: true })).status).toBe(200);
    expect((await request('/boards', 'GET', undefined, state.userId)).status).toBe(403);
    const refresh = () => fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: `refreshToken=${generateRefreshToken(state.userId, 0)}` } });
    expect((await refresh()).status).toBe(403);
    expect((await request('/auth/login', 'POST', { email: 'user@example.com', password: 'test-password' }, null)).status).toBe(403);
    await request(`/admin/users/${state.userId}/block`, 'PATCH', { blocked: false });
    expect((await request('/boards', 'GET', undefined, state.userId)).status).toBe(401);
    expect((await refresh()).status).toBe(401);
    const login = await request('/auth/login', 'POST', { email: 'user@example.com', password: 'test-password' }, null);
    expect(login.status).toBe(200);
    const session = await login.json();
    expect((await fetch(`${base}/api/boards`, { headers: { Authorization: `Bearer ${session.accessToken}` } })).status).toBe(200);
  });
  it('disconnects an already connected socket when the administrator blocks the account', async () => {
    const socket = await socketForUser();
    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));
    await request(`/admin/users/${state.userId}/block`, 'PATCH', { blocked: true });
    expect(await disconnected).toBe('io server disconnect');
    expect(socket.connected).toBe(false);
  });
  it('rechecks the database for packets from an existing connection even without a room broadcast', async () => {
    const socket = await socketForUser();
    state.users.get(state.userId).sessionVersion++;
    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));
    socket.emit('cursor-move', { x: 10, y: 20 });
    expect(await disconnected).toBe('io server disconnect');
  });
});

describe('deletion and honest statistics', () => {
  it('counts distinct active accounts, not tabs, and excludes blocked and expired presence', async () => {
    state.presence = [{ userId: state.userId, tabId: 'one', lastActive: new Date() }, { userId: state.userId, tabId: 'two', lastActive: new Date() },
      { userId: state.adminId, tabId: 'expired', lastActive: new Date(Date.now() - 100_000) }];
    const data = await (await request('/admin/online')).json();
    expect(data.count).toBe(1); expect(data.users[0].tabs).toBe(2);
    await request(`/admin/users/${state.userId}/block`, 'PATCH', { blocked: true });
    expect((await (await request('/admin/online')).json()).count).toBe(0);
  });
  it('requires current email and board-count confirmation, deletes owned boards and evicts their cache', async () => {
    await getBoardElements('board');
    const preview = await (await request(`/admin/users/${state.userId}/deletion-preview`)).json();
    expect(preview.boards).toBe(1);
    expect((await request(`/admin/users/${state.userId}`, 'DELETE', { confirmEmail: preview.email, expectedBoards: 0 })).status).toBe(409);
    expect((await request(`/admin/users/${state.userId}`, 'DELETE', { confirmEmail: 'wrong@example.com', expectedBoards: 1 })).status).toBe(409);
    expect(state.users.has(state.userId)).toBe(true);
    expect((await request(`/admin/users/${state.userId}`, 'DELETE', { confirmEmail: preview.email, expectedBoards: 1 })).status).toBe(200);
    expect(state.users.has(state.userId)).toBe(false); expect(state.boards.has('board')).toBe(false);
    expect(await getBoardElements('board')).toEqual([]);
    expect((await request('/boards', 'GET', undefined, state.userId)).status).toBe(401);
  });
  it('does not invent visits or registrations before the recorded tracking start', async () => {
    const data = await (await request('/admin/overview')).json();
    expect(data.users).toBe(2); expect(data.boards).toBe(1);
    const start = new Date(data.startedAt).toISOString().slice(0, 10);
    expect(data.series.every((day: any) => day.date >= start)).toBe(true);
    expect(data.series.every((day: any) => day.visits === 0 && day.newVisitors === 0 && day.registrations === 0)).toBe(true);
    expect(data.series.length).toBeLessThanOrEqual(4);
  });
});
