import { expect, it, vi } from 'vitest';
import { generateAccessToken, verifyAccessToken } from '../services/tokens.js';

vi.mock('../config.js', () => ({ config: { JWT_SECRET: 'local-test-access-key' } }));

it('carries the stable account ID and current session version with a display name', () => {
  const token = generateAccessToken('account-id', 'New name', 3);
  expect(verifyAccessToken(token)).toMatchObject({
    userId: 'account-id',
    name: 'New name',
    sessionVersion: 3,
  });
});
