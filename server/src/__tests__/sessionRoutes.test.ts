import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '../prisma.js';
import { generateAccessToken, generateRefreshToken } from '../services/tokens.js';

vi.mock('../config.js', () => ({
  config: {
    JWT_SECRET: 'test-access-secret-that-is-not-a-real-key',
    REFRESH_SECRET: 'test-refresh-secret-that-is-not-a-real-key',
    NODE_ENV: 'production',
  },
}));
vi.mock('../prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async () => ({
        id: 'user',
        name: 'Test',
        email: 'test@example.com',
        sessionVersion: 0,
        blockedAt: null,
      })),
      update: vi.fn(async () => ({})),
    },
  },
}));

let server: Server;
let base: string;
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const { default: authRouter } = await import('../routes/auth.js');
  const app = express();
  app.use(express.json(), cookieParser());
  app.use('/api/auth', authRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('refresh cookie contract', () => {
  it('restores the user and rotates a persistent HttpOnly Secure SameSite cookie', async () => {
    const response = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${generateRefreshToken('user')}` },
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.user.id).toBe('user');
    expect(data.accessToken).toBeTypeOf('string');
    expect(data).not.toHaveProperty('refreshToken');
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=604800');
    expect(cookie).toContain('Path=/');
  });
  it('does not authenticate without a refresh cookie', async () => {
    expect((await fetch(`${base}/api/auth/refresh`, { method: 'POST' })).status).toBe(401);
  });
  it('rejects a forged refresh cookie and clears it', async () => {
    const response = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: 'refreshToken=forged' },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toContain('Expires=Thu, 01 Jan 1970');
  });
});

it('renames the authenticated account by its permanent ID', async () => {
  const response = await fetch(base + '/api/auth/me', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + generateAccessToken('user', 'Test'),
    },
    body: JSON.stringify({ name: '  Updated  ', id: 'somebody-else' }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ name: 'Updated' });
  expect(prisma.user.update).toHaveBeenCalledWith({
    where: { id: 'user' },
    data: { name: 'Updated' },
  });
});
