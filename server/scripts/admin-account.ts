import { z } from 'zod';
import { config } from '../src/config.js';
import { prisma } from '../src/prisma.js';

try {
  const email = z.string().email().parse(process.argv[2] || config.ADMIN_EMAIL).trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, name: true, createdAt: true } });
  if (!user) {
    console.error('Существующий аккаунт не найден. Новый регистрант не получает права по совпадению email.');
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify(user, null, 2));
    console.log('Это поиск записи, а не подтверждение владения email. Перед привязкой ID подтвердите владельца существующего аккаунта. Права не изменены.');
  }
} catch (error) {
  console.error(error instanceof z.ZodError ? 'Укажите корректный email после команды.' : 'Не удалось прочитать аккаунт. Проверьте подключение к БД.');
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
