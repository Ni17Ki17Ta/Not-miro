import type { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../services/tokens.js';
import { activeAccount, AccountError, isAdminUser } from '../services/account.js';

// Расширяем тип Request, чтобы добавить свои поля
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userName?: string;
      isAdmin?: boolean;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется авторизация', code: 'NO_TOKEN' });
    return;
  }

  const token = header.slice(7).trim();
  let payload;
  try { payload = verifyAccessToken(token); } catch {
    res.status(401).json({ error: 'Неверный или истёкший токен', code: 'INVALID_TOKEN' });
    return;
  }
  try {
    const user = await activeAccount(payload.userId, payload.sessionVersion ?? 0);
    req.userId = user.id;
    req.userName = user.name;
    req.isAdmin = isAdminUser(user);
    next();
  } catch (error) {
    if (error instanceof AccountError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
    next(error);
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAdmin) { res.status(403).json({ error: 'Доступ только администратору', code: 'ADMIN_REQUIRED' }); return; }
  next();
}
