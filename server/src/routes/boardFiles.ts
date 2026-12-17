import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { BoardError, checkBoardAccess } from '../services/boards.js';
import { splitAttachmentName } from '../services/attachmentName.js';
import { convertWordPreview } from '../services/wordPreview.js';
import { applyOperation, getBoardElements, saveNow, setBoardOwner } from '../socket/boardStore.js';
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
const revision = (req: Request) =>
  z.coerce.number().int().min(0).max(1).default(0).parse(req.query.revision);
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
    const rev = revision(req);
    await prisma.boardFilePage.upsert({
      where: { fileId_revision_page: { fileId: file.id, revision: rev, page } },
      create: { fileId: file.id, revision: rev, page, content: bytes },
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
      where: {
        fileId: req.params.fileId,
        revision: revision(req),
        page,
        file: { boardId: ctx.board.id },
      },
      select: { content: true },
    });
    if (!found) throw new BoardError('FILE_NOT_FOUND', 'Страница не найдена', 404);
    res.type('image/jpeg').set('Cache-Control', 'private, no-store').send(found.content);
  })
);
router.post(
  '/:fileId/word-preview',
  requireAuth,
  run(async (req, res) => {
    const ctx = await access(req);
    if (!allows(ctx.role, 'editor'))
      throw new BoardError('FORBIDDEN', 'Требуются права редактора', 403);
    const file = await prisma.boardFile.findFirst({
      where: { id: req.params.fileId, boardId: ctx.board.id },
      select: { id: true, name: true, content: true },
    });
    if (!file) throw new BoardError('FILE_NOT_FOUND', 'Файл не найден', 404);
    if (!/\.docx$/i.test(file.name))
      throw new BoardError('WORD_REQUIRED', 'Ожидается документ DOCX', 415);
    const pdf = await convertWordPreview(file.id, file.content);
    if (!allows((await access(req)).role, 'editor'))
      throw new BoardError('FORBIDDEN', 'Требуются права редактора', 403);
    res.type('application/pdf').set('Cache-Control', 'private, no-store').send(pdf);
  })
);

const changeAttachment = z.discriminatedUnion('action', [
  z.object({ action: z.literal('rename'), name: z.string().trim().min(1).max(200) }),
  z.object({
    action: z.literal('refresh'),
    total: z.number().int().min(1).max(128),
    ratio: z.number().min(0.01).max(100),
  }),
]);

router.patch(
  '/:fileId/objects/:objectId',
  requireAuth,
  run(async (req, res) => {
    const ctx = await access(req),
      boardId = ctx.board.id,
      user = req.userId!;
    if (!allows(ctx.role, 'editor'))
      throw new BoardError('FORBIDDEN', 'Требуются права редактора', 403);
    const change = changeAttachment.parse(req.body);
    const file = await prisma.boardFile.findFirst({
      where: { id: req.params.fileId, boardId },
      select: { id: true, name: true },
    });
    if (!file) throw new BoardError('FILE_NOT_FOUND', 'Файл не найден', 404);
    if (change.action === 'refresh') {
      if (!/\.docx$/i.test(file.name))
        throw new BoardError('WORD_REQUIRED', 'Ожидается документ DOCX', 415);
      const pages = await prisma.boardFilePage.count({
        where: { fileId: file.id, revision: 1, page: { gte: 0, lt: change.total } },
      });
      if (pages !== change.total)
        throw new BoardError('PREVIEW_INCOMPLETE', 'Превью ещё загружается', 409);
    }
    const el = (await getBoardElements(boardId)).find(
      (object) => object.id === req.params.objectId
    );
    if (!el || el.widget?.kind !== 'file' || el.widget.assetId !== file.id)
      throw new BoardError('FILE_NOT_FOUND', 'Вложение на доске не найдено', 404);
    if (el.locked || (!ctx.isOwner && el.createdBy !== user))
      throw new BoardError('FORBIDDEN', 'Нет прав на изменение этого вложения', 403);
    const widget = { ...el.widget };
    let height = el.height;
    if (change.action === 'rename') {
      const { extension } = splitAttachmentName(file.name);
      const name = (
        extension && change.name.toLowerCase().endsWith(extension.toLowerCase())
          ? change.name.slice(0, -extension.length)
          : change.name
      ).trim();
      if (!name || name === extension || /[\x00-\x1f\x7f]/.test(name))
        throw new BoardError('NAME_INVALID', 'Введите название файла', 400);
      if (name.length + extension.length > 200)
        throw new BoardError(
          'NAME_LENGTH',
          'Название вместе с расширением должно быть не длиннее 200 символов',
          400
        );
      widget.title = name + extension;
    } else {
      if (widget.extracted)
        throw new BoardError('PAGE_EXTRACTED', 'Обновите превью исходного вложения', 409);
      if (widget.previewRevision === 1) {
        res.json({ element: el });
        return;
      }
      widget.total = change.total;
      widget.page = Math.min(widget.page, change.total - 1);
      widget.preview = true;
      widget.previewRevision = 1;
      delete widget.previewError;
      height = (el.width ?? 320) * change.ratio;
    }
    setBoardOwner(boardId, ctx.board.ownerId);
    const result = applyOperation(
      boardId,
      { type: 'update', element: { ...el, height, widget } },
      user
    );
    if (!result.ok || result.operation?.type !== 'update')
      throw new BoardError('FILE_UPDATE_FAILED', 'Не удалось сохранить изменения вложения', 409);
    req.app.get('io')?.to(boardId).emit('board-operation', result.operation);
    await saveNow(boardId);
    res.json({ element: result.operation.element });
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
