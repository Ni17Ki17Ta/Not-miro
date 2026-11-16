import bcrypt from 'bcryptjs';
import { prisma } from '../prisma.js';
import { accountSelect, AccountError, activeAccount, publicUser } from './account.js';
import { recordRegistration } from './analytics.js';
import {
  generateAccessToken,
  generateRefreshToken,
} from './tokens.js';

// ============ Типы ============

export interface AuthResult {
  user: { id: string; email: string; name: string };
  accessToken: string;
  refreshToken: string;
}

export class AuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 400,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

// ============ Регистрация ============

export async function registerUser(
  email: string,
  password: string,
  name: string,
): Promise<AuthResult> {
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new AuthError('USER_EXISTS', 'Пользователь с таким email уже существует', 409);
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { email: normalizedEmail, password: hashedPassword, name: name.trim() }, select: accountSelect,
    });
    await recordRegistration(tx);
    return created;
  });

  const accessToken = generateAccessToken(user.id, user.name, user.sessionVersion);
  const refreshToken = generateRefreshToken(user.id, user.sessionVersion);

  return { user: publicUser(user), accessToken, refreshToken };
}

// ============ Логин ============

export async function loginUser(email: string, password: string): Promise<AuthResult> {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { ...accountSelect, password: true },
  });

  if (!user) {
    // Не раскрываем, что юзера нет (защита от перебора email)
    throw new AuthError('INVALID_CREDENTIALS', 'Неверный email или пароль', 401);
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    throw new AuthError('INVALID_CREDENTIALS', 'Неверный email или пароль', 401);
  }

  if (user.blockedAt) throw new AccountError('ACCOUNT_BLOCKED', 'Доступ к аккаунту заблокирован', 403);

  const accessToken = generateAccessToken(user.id, user.name, user.sessionVersion);
  const refreshToken = generateRefreshToken(user.id, user.sessionVersion);

  return {
    user: publicUser(user),
    accessToken,
    refreshToken,
  };
}

// ============ Получить пользователя по ID (для /me) ============

export async function getUserById(userId: string) {
  return publicUser(await activeAccount(userId));
}
