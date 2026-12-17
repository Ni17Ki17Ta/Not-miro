import type { Server as SocketServer } from 'socket.io';
import { verifyAccessToken } from '../services/tokens.js';
import { logger } from '../logger.js';
import { setupHandlers } from './handlers.js';
import { activeAccount } from '../services/account.js';

/**
 * Настраивает Socket.IO: JWT-аутентификация в handshake + регистрация обработчиков.
 *
 * Клиент должен подключаться так:
 *   io({ auth: { token: accessToken } })
 *
 * Если токена нет / он невалидный — соединение отклоняется до `connection`.
 */
export function setupSocket(io: SocketServer): void {
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;

    if (!token || typeof token !== 'string') {
      logger.warn({ socketId: socket.id }, 'Socket auth failed: no token');
      return next(new Error('AUTH_REQUIRED'));
    }

    try {
      const payload = verifyAccessToken(token);
      const user = await activeAccount(payload.userId, payload.sessionVersion ?? 0);
      // Кладём данные в socket.data, чтобы handlers.ts мог их использовать
      socket.data.userId = payload.userId;
      socket.data.userName = user.name;
      socket.data.sessionVersion = payload.sessionVersion ?? 0;
      // Дублируем на верхний уровень для удобства в handlers (AuthSocket)
      (socket as unknown as { userId?: string }).userId = payload.userId;
      (socket as unknown as { userName?: string }).userName = user.name;
      next();
    } catch (err) {
      logger.warn({ socketId: socket.id, err }, 'Socket auth failed: invalid token');
      return next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', (socket) => {
    void socket.join(`user:${socket.data.userId}`);
    // Re-check revocation on every event, not just on the initial handshake.
    // Preserve packet order even when the revocation check takes longer for one edit.
    let pending = Promise.resolve();
    socket.use((_packet, next) => {
      pending = pending.then(async () => {
        if (!socket.connected) return;
        try {
          const user = await activeAccount(socket.data.userId, socket.data.sessionVersion);
          (socket as unknown as { userName?: string }).userName = user.name;
          next();
        } catch {
          socket.emit('account-disabled');
          next(new Error('SESSION_REVOKED'));
          socket.disconnect(true);
        }
      });
    });
  });

  setupHandlers(io);

  logger.info('✅ Socket.IO ready (JWT auth enabled)');
}
