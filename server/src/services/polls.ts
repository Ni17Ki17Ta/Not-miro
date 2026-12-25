import { randomUUID } from 'node:crypto';
import { prisma } from '../prisma.js';
import { getBoardElements } from '../socket/boardStore.js';
import { allows } from './accessPolicy.js';
import { BoardError, type checkBoardAccess } from './boards.js';
import { pollOptions, type Poll, type PollAction } from './pollSchema.js';

type Access = Awaited<ReturnType<typeof checkBoardAccess>>;

export async function listPolls(boardId: string, userId: string): Promise<Poll[]> {
  const polls = await prisma.boardPoll.findMany({
    where: { boardId },
    include: { votes: { where: { userId }, select: { optionId: true } } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
  });
  const ended = polls.filter((poll) => poll.endedAt).map((poll) => poll.id);
  const totals = ended.length
    ? await prisma.boardVote.groupBy({
        by: ['pollId', 'optionId'],
        where: { pollId: { in: ended } },
        _count: { _all: true },
      })
    : [];
  const results = new Map<string, NonNullable<Poll['results']>>();
  for (const { pollId, optionId, _count } of totals) {
    const result = results.get(pollId) ?? { total: 0, counts: {} };
    result.counts[optionId] = _count._all;
    result.total += _count._all;
    results.set(pollId, result);
  }
  return polls.map(({ id, creatorId, question, startedAt, endedAt, options, votes }) => ({
    id,
    creatorId,
    question,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt?.toISOString() ?? null,
    options: pollOptions.parse(options),
    myVote: votes[0]?.optionId ?? null,
    results: endedAt ? (results.get(id) ?? { total: 0, counts: {} }) : null,
  }));
}

export async function changePoll(access: Access, userId: string, action: PollAction) {
  const { board, role, permissions, isOwner } = access;
  const minimum = action.type === 'vote' ? permissions.vote : permissions.managePolls;
  if (!allows(role, minimum)) throw new BoardError('FORBIDDEN', 'Недостаточно прав', 403);
  if (action.type === 'start') {
    if (action.options.some((option) => option.elementId)) {
      const elements = await getBoardElements(board.id);
      const hidden = new Set(
        elements.filter((el) => el.widget?.kind === 'frame' && el.widget.hidden).map((el) => el.id),
      );
      const visible = new Set(
        elements
          .filter((el) => !hidden.has(el.id) && !hidden.has(el.frameId ?? ''))
          .map((el) => el.id),
      );
      if (action.options.some((option) => option.elementId && !visible.has(option.elementId)))
        throw new BoardError('OBJECT_NOT_FOUND', 'Объект не найден на этой доске', 404);
    }
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Board" WHERE id = ${board.id} FOR UPDATE`;
      const existing = await tx.boardPoll.findUnique({ where: { id: action.id } });
      if (existing?.boardId === board.id && existing.creatorId === userId) return false;
      if (
        existing ||
        (await tx.boardPoll.findFirst({ where: { boardId: board.id, endedAt: null } }))
      )
        throw new BoardError('POLL_ACTIVE', 'Сначала завершите активное голосование', 409);
      await tx.boardPoll.create({
        data: {
          id: action.id,
          boardId: board.id,
          creatorId: userId,
          question: action.question,
          options: action.options.map((option) => ({ ...option, id: randomUUID() })),
        },
      });
      return true;
    });
  }
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "BoardPoll" WHERE id = ${action.id} AND "boardId" = ${board.id} FOR UPDATE`;
    const poll = await tx.boardPoll.findFirst({ where: { id: action.id, boardId: board.id } });
    if (!poll) throw new BoardError('POLL_NOT_FOUND', 'Голосование не найдено', 404);
    if (action.type === 'end') {
      if (!isOwner && poll.creatorId !== userId)
        throw new BoardError(
          'FORBIDDEN',
          'Завершить голосование может его автор или владелец доски',
          403,
        );
      if (poll.endedAt) return false;
      await tx.boardPoll.update({ where: { id: poll.id }, data: { endedAt: new Date() } });
      return true;
    }
    if (poll.endedAt) throw new BoardError('POLL_ENDED', 'Голосование уже завершено', 409);
    if (!pollOptions.parse(poll.options).some((option) => option.id === action.optionId))
      throw new BoardError('OPTION_NOT_FOUND', 'Вариант не относится к этому голосованию', 404);
    const vote = { pollId: poll.id, userId, optionId: action.optionId };
    await tx.boardVote.upsert({
      where: { pollId_userId: { pollId: poll.id, userId } },
      create: vote,
      update: { optionId: action.optionId },
    });
    return true;
  });
}
