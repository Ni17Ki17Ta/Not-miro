import { prisma } from '../prisma.js';
import { config } from '../config.js';

export class AccountError extends Error {
  constructor(public code: string, message: string, public status = 401) { super(message); }
}

export function isAdminUser(user: { id: string; email: string }): boolean {
  return !!config.ADMIN_USER_ID && !!config.ADMIN_EMAIL && user.id === config.ADMIN_USER_ID
    && user.email.toLowerCase() === config.ADMIN_EMAIL;
}

export const accountSelect = { id: true, name: true, email: true, createdAt: true,
  blockedAt: true, sessionVersion: true } as const;

export function publicUser(user: { id: string; email: string; name: string; createdAt?: Date }) {
  return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt, isAdmin: isAdminUser(user) };
}

export async function activeAccount(userId: string, sessionVersion?: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: accountSelect });
  if (!user) throw new AccountError('ACCOUNT_DELETED', 'Аккаунт больше не существует');
  if (user.blockedAt) throw new AccountError('ACCOUNT_BLOCKED', 'Доступ к аккаунту заблокирован', 403);
  // Legacy tokens without a version are accepted only for accounts never revoked.
  if (sessionVersion !== undefined && sessionVersion !== user.sessionVersion) {
    throw new AccountError('SESSION_REVOKED', 'Сессия отозвана. Войдите заново');
  }
  return user;
}
