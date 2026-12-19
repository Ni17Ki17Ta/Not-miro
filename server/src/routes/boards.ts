import { reserveInlineUploads, assertBoardCreation } from '../services/uploadPolicy.js';
import { allows } from '../services/accessPolicy.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import {
  createBoard,
  getUserBoards,
  getBoardById,
  getBoardByInviteToken,
  updateBoard,
  deleteBoard,
  regenerateInviteToken,
  BoardError,
  checkBoardAccess,
} from '../services/boards.js';
import { requireAuth } from '../middleware/auth.js';
import { apiLimiter } from '../middleware/rateLimit.js';
import { refreshBoardSessions } from '../socket/access.js';
import {
  applyOperation,
  evictBoard,
  saveNow,
  getBoardElements,
  setBoardOwner,
} from '../socket/boardStore.js';
import type { Server } from 'socket.io';

const router = Router();

router.use(requireAuth);
router.use(apiLimiter);

const createBoardSchema = z.object({
  title: z.string().min(1, 'Название обязательно').max(200).trim().optional(),
});

const updateBoardSchema = z.object({
  title: z.string().min(1).max(200).trim().optional(),
});

// Схема для добавления элемента напрямую
const addElementSchema = z.object({
  element: z
    .object({
      id: z.string().min(1).max(200),
      type: z.literal('image'),
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().positive().max(1000),
      height: z.number().positive().max(1000),
      imageUrl: z
        .string()
        .max(2 * 1024 * 1024)
        .regex(/^data:image\/(?:png|jpeg|webp);base64,/),
    })
    .passthrough(),
  inviteToken: z.string().optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const boards = await getUserBoards(req.userId!);
    res.json({ boards });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createBoardSchema.parse(req.body);
    await assertBoardCreation(req.userId!);
    const board = await createBoard(req.userId!, data.title || 'Новая доска');
    res.status(201).json({ board });
  } catch (err) {
    next(err);
  }
});

// ВАЖНО: этот эндпоинт должен быть до /:id
router.post('/join/:token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const board = await getBoardByInviteToken(req.params.token, req.userId);
    res.json({ board });
  } catch (err) {
    next(err);
  }
});

router.get('/join/:token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const board = await getBoardByInviteToken(req.params.token, req.userId);
    res.json({ board });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const board = await getBoardById(req.params.id, req.userId!);
    res.json({ board });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = updateBoardSchema.parse(req.body);
    const board = await updateBoard(req.params.id, req.userId!, data);
    res.json({ board });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await deleteBoard(req.params.id, req.userId!);
    evictBoard(req.params.id);
    await refreshBoardSessions(req.app.get('io'), req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/invite', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await regenerateInviteToken(req.params.id, req.userId!);
    await refreshBoardSessions(req.app.get('io'), req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// НОВЫЙ ЭНДПОИНТ: прямое добавление элемента (обход сокета)
router.post('/:id/elements', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = addElementSchema.parse(req.body);
    const boardId = req.params.id;
    const userId = req.userId!;

    // The same owner/invitation rules as the socket join apply to image uploads.
    const { board, role } = await checkBoardAccess(boardId, userId, data.inviteToken);
    if (!allows(role, 'editor')) {
      res.status(403).json({ error: 'Недостаточно прав для добавления объектов' });
      return;
    }
    setBoardOwner(boardId, board.ownerId);
    await getBoardElements(boardId);

    await reserveInlineUploads(boardId, userId, [data.element.imageUrl]);

    // Применяем операцию add через in-memory хранилище
    const element = { ...data.element, createdBy: userId };
    const result = applyOperation(boardId, { type: 'add', element: element as any }, userId);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Ошибка добавления' });
      return;
    }

    // Принудительно сохраняем в БД немедленно
    await saveNow(boardId);

    const storedElement = (await getBoardElements(boardId)).find(
      (saved) => saved.id === element.id
    )!;
    const io = req.app.get('io') as Server | undefined;
    io?.to(boardId).emit('board-operation', { type: 'add', element: storedElement });

    res.json({ ok: true, element: storedElement });
  } catch (err) {
    next(err);
  }
});

export default router;
