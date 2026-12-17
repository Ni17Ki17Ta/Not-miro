import boardFiles from './routes/boardFiles.js';
import workspaceRouter from './routes/workspace.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as SocketServer } from 'socket.io';

import { config } from './config.js';
import { logger } from './logger.js';
import { prisma } from './prisma.js';
import { cleanupAnalytics } from './services/analytics.js';
import authRouter from './routes/auth.js';
import boardsRouter from './routes/boards.js';
import adminRouter from './routes/admin.js';
import analyticsRouter from './routes/analytics.js';
import { setupSocket } from './socket/index.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap() {
  const app = express();
  const server = http.createServer(app);

  const io = new SocketServer(server, {
    cors: { origin: config.CLIENT_URL, credentials: true },
    maxHttpBufferSize: 3 * 1024 * 1024,
  });
  app.set('io', io);

  // --- Global middleware ---
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: config.CLIENT_URL, credentials: true }));
  // УВЕЛИЧЕНО до 25 МБ для картинок base64
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  // --- Routes ---
  app.get('/view/:token', (_req, res, next) => {
    res.removeHeader('X-Frame-Options');
    next();
  });
  app.use('/api/auth', authRouter);
  app.use('/api/workspace/:id/files', boardFiles);
  app.use('/api/workspace', workspaceRouter);
  app.use('/api/boards', boardsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/analytics', analyticsRouter);

  // --- Socket.IO ---
  setupSocket(io);
  const analyticsCleanup = setInterval(() => {
    void cleanupAnalytics().catch((err) => logger.warn({ err }, 'Analytics cleanup failed'));
  }, 60_000);
  analyticsCleanup.unref();

  // --- Healthcheck ---
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), uptime: process.uptime() });
  });

  // --- Раздача статики клиента (production) ---
  if (config.NODE_ENV === 'production') {
    const clientDist = path.resolve(__dirname, '../../client/dist');
    app.use(express.static(clientDist));

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // --- Error handling ---
  app.use(notFoundHandler);
  app.use(errorHandler);

  // --- Start ---
  server.listen(config.PORT, () => {
    logger.info(`🚀 Not Miro server: http://localhost:${config.PORT}`);
  });

  // --- Graceful shutdown ---
  const shutdown = async (signal: string) => {
    clearInterval(analyticsCleanup);
    logger.info(`Received ${signal}, shutting down...`);
    io.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled rejection');
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught exception');
  process.exit(1);
});

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
