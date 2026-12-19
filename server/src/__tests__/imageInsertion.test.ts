import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateAccessToken } from '../services/tokens.js';
import { evictBoard, getBoardElements } from '../socket/boardStore.js';
import boardsRouter from '../routes/boards.js';
import { errorHandler } from '../middleware/error.js';

vi.mock('../services/uploadPolicy.js', () => ({
  reserveInlineUploads: vi.fn(async () => {}),
  assertBoardCreation: vi.fn(async () => {}),
}));
vi.mock('../config.js', () => ({ config: { JWT_SECRET: 'test-access-secret-that-is-not-a-real-key',
  REFRESH_SECRET: 'test-refresh-secret-that-is-not-a-real-key', NODE_ENV: 'test' } }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../prisma.js', () => ({ prisma: { user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
  id: where.id, name: 'Test', email: `${where.id}@example.com`, sessionVersion: 0, blockedAt: null,
})) }, board: {
  findUnique: vi.fn(async () => ({ id: 'board', ownerId: 'owner', title: 'Test', elements: '[]',
    inviteToken: 'invite', inviteExpiresAt: new Date('2099-01-01') })),
  update: vi.fn(async () => ({})),
} } }));

let server: Server;
let base: string;
const emit = vi.fn();
const to = vi.fn(() => ({ emit }));
beforeAll(async () => {
  const app = express();
  app.set('io', { to });
  app.use(express.json());
  app.use('/api/boards', boardsRouter);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => { evictBoard('board'); emit.mockClear(); to.mockClear(); });
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
const image = { id: 'image', type: 'image', x: 10, y: 20, width: 100, height: 50,
  imageUrl: 'data:image/png;base64,AAAA', createdBy: 'spoofed', color: '#000', strokeWidth: 0, version: 1, updatedAt: 1 };

async function insert(userId: string, inviteToken?: string) {
  return fetch(`${base}/api/boards/board/elements`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${generateAccessToken(userId, 'Test')}` },
    body: JSON.stringify({ element: image, inviteToken }) });
}

describe('shared image insertion endpoint', () => {
  it('loads the board, saves the image and broadcasts it even before the socket joins', async () => {
    expect((await insert('owner')).status).toBe(200);
    const saved = (await getBoardElements('board'))[0];
    expect(saved).toMatchObject({ ...image, createdBy: 'owner', updatedAt: expect.any(Number) });
    expect(to).toHaveBeenCalledWith('board');
    expect(emit).toHaveBeenCalledWith('board-operation', { type: 'add', element: saved });
  });
  it('allows an invited participant and attributes the image to the authenticated user', async () => {
    expect((await insert('guest', 'invite')).status).toBe(200);
    expect((await getBoardElements('board'))[0].createdBy).toBe('guest');
  });
  it('rejects a guest without the correct invitation and does not broadcast', async () => {
    expect((await insert('guest', 'wrong')).status).toBe(403);
    expect(emit).not.toHaveBeenCalled();
  });
  it('rejects malformed image data before storing or broadcasting it', async () => {
    const response = await fetch(`${base}/api/boards/board/elements`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${generateAccessToken('owner', 'Test')}` },
      body: JSON.stringify({ element: { ...image, width: -20, imageUrl: 'https://example.com/not-an-upload' } }) });
    expect(response.status).toBe(400);
    expect(emit).not.toHaveBeenCalled();
  });
});
