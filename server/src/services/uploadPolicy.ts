import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { AccountError } from './account.js';

export const mib = 1024 * 1024;
export const uploadPolicySchema = z.object({
  maxUploadMiB: z.number().int().min(1).max(10),
  totalUploadMiB: z.number().int().min(0).max(100_000).nullable(),
  uploadsEnabled: z.boolean(),
  boardsEnabled: z.boolean(),
});
export const uploadPolicySelect = {
  maxUploadMiB: true,
  totalUploadMiB: true,
  uploadsEnabled: true,
  boardsEnabled: true,
} as const;

export async function uploadUsage(db: Prisma.TransactionClient, userId: string) {
  const where = { uploadedBy: userId };
  const [files, images] = await Promise.all([
    db.boardFile.aggregate({ where, _sum: { byteSize: true } }),
    db.boardInlineUpload.aggregate({ where, _sum: { byteSize: true } }),
  ]);
  return (files._sum.byteSize ?? 0) + (images._sum.byteSize ?? 0);
}

async function lockUploader(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const policy = await tx.user.findUnique({ where: { id: userId }, select: uploadPolicySelect });
  if (!policy) throw new AccountError('ACCOUNT_DELETED', 'Аккаунт больше не существует');
  if (!policy.uploadsEnabled)
    throw new AccountError(
      'UPLOAD_DISABLED',
      'Администратор отключил загрузку файлов для вашего аккаунта',
      403,
    );
  return policy;
}

async function checkUploadSize(
  tx: Prisma.TransactionClient,
  userId: string,
  sizes: number[],
  policy: z.infer<typeof uploadPolicySchema>,
) {
  if (sizes.some((bytes) => bytes > policy.maxUploadMiB * mib))
    throw new AccountError(
      'UPLOAD_SIZE',
      'Лимит одного файла — ' + policy.maxUploadMiB + ' МиБ',
      413,
    );
  const bytes = sizes.reduce((sum, size) => sum + size, 0);
  if (
    bytes &&
    policy.totalUploadMiB !== null &&
    (await uploadUsage(tx, userId)) + bytes > policy.totalUploadMiB * mib
  )
    throw new AccountError(
      'UPLOAD_QUOTA',
      'Недостаточно места в личном лимите вложений (' + policy.totalUploadMiB + ' МиБ)',
      413,
    );
}

export async function storeBoardFile(
  boardId: string,
  userId: string,
  name: string,
  mime: string,
  content: Buffer,
) {
  return prisma.$transaction(async (tx) => {
    const policy = await lockUploader(tx, userId);
    await checkUploadSize(tx, userId, [content.length], policy);
    await tx.$queryRaw`SELECT "id" FROM "Board" WHERE "id" = ${boardId} FOR UPDATE`;
    if ((await tx.boardFile.count({ where: { boardId } })) >= 100)
      throw new AccountError('FILE_LIMIT', 'На доске может быть до 100 файлов', 409);
    return tx.boardFile.create({
      data: { boardId, name, mime, content, byteSize: content.length, uploadedBy: userId },
      select: { id: true },
    });
  });
}

export async function reserveInlineUploads(boardId: string, userId: string, urls: string[]) {
  if (!urls.length) return;
  const entries = [...new Set(urls)].map((url) => {
    const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    return {
      boardId,
      digest: createHash('sha256').update(data).digest('hex'),
      uploadedBy: userId,
      byteSize: data.length,
    };
  });
  await prisma.$transaction(async (tx) => {
    const policy = await lockUploader(tx, userId);
    const used = await tx.boardInlineUpload.findMany({
      where: { boardId, digest: { in: entries.map((e) => e.digest) } },
      select: { digest: true },
    });
    const existing = new Set(used.map((e) => e.digest));
    const added = entries.filter((e) => !existing.has(e.digest));
    await checkUploadSize(
      tx,
      userId,
      added.map((e) => e.byteSize),
      policy,
    );
    if (added.length) await tx.boardInlineUpload.createMany({ data: added, skipDuplicates: true });
  });
}

export async function assertBoardCreation(userId: string) {
  const policy = await prisma.user.findUnique({
    where: { id: userId },
    select: { boardsEnabled: true },
  });
  if (policy?.boardsEnabled === false)
    throw new AccountError(
      'BOARD_CREATION_DISABLED',
      'Администратор отключил создание и импорт досок для вашего аккаунта',
      403,
    );
}
