import {
  boardPermissions,
  inviteRole,
  roleSchema,
  type BoardRole,
  type Permissions,
} from './accessPolicy.js';
import crypto from 'node:crypto';
import { prisma } from '../prisma.js';

export class BoardError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 400
  ) {
    super(message);
    this.name = 'BoardError';
  }
}

const INVITE_TTL_DAYS = 7;

function generateInviteToken(): string {
  return crypto.randomUUID();
}

function inviteExpiresAt(): Date {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

// ============ Создание доски ============

export async function createBoard(userId: string, title: string) {
  return prisma.board.create({
    data: {
      title: title.trim() || 'Новая доска',
      ownerId: userId,
      inviteToken: generateInviteToken(),
      inviteExpiresAt: inviteExpiresAt(),
    },
    select: {
      id: true,
      title: true,
      inviteToken: true,
      inviteExpiresAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

// ============ Все доски пользователя ============

export async function getUserBoards(userId: string) {
  const boards = await prisma.board.findMany({
    where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      title: true,
      ownerId: true,
      inviteToken: true,
      createdAt: true,
      updatedAt: true,
      coverFrameId: true,
    },
  });
  return boards.map(({ ownerId, inviteToken, ...board }) => ({
    ...board,
    inviteToken: ownerId === userId ? inviteToken : '',
    isOwner: ownerId === userId,
  }));
}
export async function getBoardById(boardId: string, userId: string) {
  const access = await checkBoardAccess(boardId, userId);
  return boardResponse(access.board, access.role, access.permissions);
}
export async function getBoardByInviteToken(
  token: string,
  userId?: string,
  { viewerOnly = false, record = true } = {}
) {
  const board = await prisma.board.findUnique({ where: { inviteToken: token } });
  if (!board) throw new BoardError('INVITE_INVALID', 'Приглашение недействительно', 404);
  if (viewerOnly && board.publicRole !== 'viewer')
    throw new BoardError('FORBIDDEN', 'Публичный просмотр закрыт', 403);
  const role =
    board.ownerId === userId && !viewerOnly
      ? 'owner'
      : inviteRole(board.publicRole, board.inviteExpiresAt >= new Date(), !!userId);
  if (!role) throw new BoardError('FORBIDDEN', 'Доступ по ссылке закрыт', 403);
  const response = boardResponse(board, role, boardPermissions(board.permissions));
  if (record && userId && userId !== board.ownerId) {
    await prisma.boardLinkVisit.createMany({
      data: { boardId: board.id, token, userId },
      skipDuplicates: true,
    });
  }
  return response;
}
function boardResponse(
  board: {
    id: string;
    title: string;
    ownerId: string;
    inviteToken: string;
    inviteExpiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
    elements: string;
    settings: unknown;
  },
  role: BoardRole,
  permissions: Permissions
) {
  return {
    id: board.id,
    title: board.title,
    inviteToken: role === 'owner' ? board.inviteToken : '',
    inviteExpiresAt: board.inviteExpiresAt,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    elements: JSON.parse(board.elements),
    settings: board.settings,
    role,
    permissions,
  };
}

// ============ Обновление доски (только владелец) ============

export async function updateBoard(boardId: string, userId: string, data: { title?: string }) {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) {
    throw new BoardError('BOARD_NOT_FOUND', 'Доска не найдена', 404);
  }
  if (board.ownerId !== userId) {
    throw new BoardError('FORBIDDEN', 'Только владелец может изменять доску', 403);
  }

  return prisma.board.update({
    where: { id: boardId },
    data: {
      ...(data.title !== undefined && { title: data.title.trim() || 'Без названия' }),
    },
    select: {
      id: true,
      title: true,
      updatedAt: true,
    },
  });
}

// ============ Удаление доски (только владелец) ============

export async function deleteBoard(boardId: string, userId: string) {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) {
    throw new BoardError('BOARD_NOT_FOUND', 'Доска не найдена', 404);
  }
  if (board.ownerId !== userId) {
    throw new BoardError('FORBIDDEN', 'Только владелец может удалить доску', 403);
  }
  await prisma.board.delete({ where: { id: boardId } });
}

// ============ Регенерация invite-токена (только владелец) ============
// Старая ссылка становится невалидной

export async function regenerateInviteToken(boardId: string, userId: string) {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) {
    throw new BoardError('BOARD_NOT_FOUND', 'Доска не найдена', 404);
  }
  if (board.ownerId !== userId) {
    throw new BoardError('FORBIDDEN', 'Только владелец может регенерировать приглашение', 403);
  }

  return prisma.board.update({
    where: { id: boardId },
    data: {
      inviteToken: generateInviteToken(),
      linkStatsSince: new Date(),
      inviteExpiresAt: inviteExpiresAt(),
    },
    select: {
      inviteToken: true,
      inviteExpiresAt: true,
    },
  });
}

// ============ Проверка доступа (для сокетов) ============

export async function checkBoardAccess(boardId: string, userId?: string, token?: string) {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) throw new BoardError('BOARD_NOT_FOUND', 'Доска не найдена', 404);
  let role: BoardRole | null = board.ownerId === userId ? 'owner' : null;
  if (!role && userId && prisma.boardMember) {
    const membership = await prisma.boardMember.findUnique({
      where: { boardId_userId: { boardId, userId } },
    });
    const parsed = roleSchema.safeParse(membership?.role);
    if (parsed.success) role = parsed.data;
  }
  role ??= inviteRole(
    board.publicRole,
    !!token && board.inviteToken === token && board.inviteExpiresAt >= new Date(),
    !!userId
  );
  if (!role) throw new BoardError('FORBIDDEN', 'Нет доступа к этой доске', 403);
  return {
    board,
    role,
    isOwner: role === 'owner',
    permissions: boardPermissions(board.permissions),
  };
}
