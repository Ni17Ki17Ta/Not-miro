import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { BoardError, checkBoardAccess } from '../services/boards.js';
import { allows } from '../services/accessPolicy.js';

const router = Router({ mergeParams: true });
const MAX = 10 * 1024 * 1024;
const encoded = z
  .string()
  .min(4)
  .max(Math.ceil((MAX * 4) / 3) + 4)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
const token = (req: Request) =>
  typeof req.query.invite === 'string' ? req.query.invite : undefined;
const access = (req: Request) => checkBoardAccess(req.params.id, req.userId, token(req));
type Handler = (req: Request, res: Response) => Promise<unknown>;
const run = (fn: Handler) => (req: Request, res: Response, next: NextFunction) =>
  void fn(req, res).catch(next);
const optionalAuth = (req: Request, res: Response, next: NextFunction) => {
  if (req.headers.authorization) void requireAuth(req, res, next);
  else next();
};
router.post(
  '/',
  requireAuth,
  run(async (req, res) => {
    const ctx = await access(req);
    if (!allows(ctx.role, 'editor'))
      throw new BoardError('FORBIDDEN', 'Требуются права редактора', 403);
    const input = z
      .object({ name: z.string().min(1).max(200), mime: z.string().max(120), content: encoded })
      .parse(req.body);
    const content = Buffer.from(input.content, 'base64');
    if (content.length > MAX)
      throw new BoardError('FILE_LIMIT', 'Максимальный размер файла — 10 МБ', 413);
    const count = await prisma.boardFile.count({ where: { boardId: ctx.board.id } });
    if (count >= 100) throw new BoardError('FILE_LIMIT', 'На доске может быть до 100 файлов', 409);
    const file = await prisma.boardFile.create({
      data: { ...input, content, boardId: ctx.board.id },
      select: { id: true },
    });
    res.status(201).json(file);
  })
);
router.put(
  '/:fileId/pages/:page',
  requireAuth,
  run(async (req, res) => {
    const ctx = await access(req);
    if (!allows(ctx.role, 'editor'))
      throw new BoardError('FORBIDDEN', 'Требуются права редактора', 403);
    const page = z.coerce.number().int().min(0).max(127).parse(req.params.page);
    const { content } = z.object({ content: encoded.max(1_500_000) }).parse(req.body);
    const bytes = Buffer.from(content, 'base64');
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
      throw new BoardError('INVALID_PREVIEW', 'Ожидается изображение JPEG', 400);
    const file = await prisma.boardFile.findFirst({
      where: { id: req.params.fileId, boardId: ctx.board.id },
      select: { id: true },
    });
    if (!file) throw new BoardError('FILE_NOT_FOUND', 'Файл не найден', 404);
    await prisma.boardFilePage.upsert({
      where: { fileId_page: { fileId: file.id, page } },
      create: { fileId: file.id, page, content: bytes },
      update: { content: bytes },
    });
    res.json({ ok: true });
  })
);
router.get(
  '/:fileId/pages/:page',
  optionalAuth,
  run(async (req, res) => {
    const ctx = await access(req);
    const page = z.coerce.number().int().min(0).max(127).parse(req.params.page);
    const found = await prisma.boardFilePage.findFirst({
      where: { fileId: req.params.fileId, page, file: { boardId: ctx.board.id } },
      select: { content: true },
    });
    if (!found) throw new BoardError('FILE_NOT_FOUND', 'Страница не найдена', 404);
    res.type('image/jpeg').set('Cache-Control', 'private, no-store').send(found.content);
  })
);
router.get(
  '/:fileId',
  optionalAuth,
  run(async (req, res) => {
    const ctx = await access(req);
    const media = req.query.play === '1';
    if (!media && !allows(ctx.role, ctx.permissions.export))
      throw new BoardError('FORBIDDEN', 'Скачивание ограничено владельцем', 403);
    const file = await prisma.boardFile.findFirst({
      where: { id: req.params.fileId, boardId: ctx.board.id },
      select: { name: true, mime: true, content: true },
    });
    if (!file) throw new BoardError('FILE_NOT_FOUND', 'Файл не найден', 404);
    if (
      media &&
      !/^(video\/(mp4|webm|ogg)|audio\/(mpeg|mp4|ogg|wav|webm|aac)|image\/(png|jpeg|webp|gif))$/.test(
        file.mime
      )
    )
      throw new BoardError('MEDIA_UNSUPPORTED', 'Формат воспроизведения не поддерживается', 415);
    res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff');
    if (media) res.type(file.mime);
    else
      res.attachment(file.name.replace(/[\x00-\x1f\x7f]/g, '_')).type('application/octet-stream');
    res.send(file.content);
  })
);
export default router;
