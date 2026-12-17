import type { BoardElement } from '../types';
import { validateElements } from '../utils/validation';
import { settingsSchema, type WorkspaceSettings } from './settings';

const maxBytes = 32 * 1024 * 1024;
const sizeError = 'Для JSON можно использовать до 32 МБ. Выберите меньше объектов.';
export function backupBlob(elements: BoardElement[], settings: WorkspaceSettings) {
  const blob = new Blob([JSON.stringify({ format: 'not-miro', version: 1, settings, elements })], {
    type: 'application/json',
  });
  if (blob.size > maxBytes || elements.length > 10_000) throw new Error(sizeError);
  return blob;
}

export async function readBackup(file: File) {
  if (file.size > maxBytes) throw new Error(sizeError);
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Не удалось прочитать файл JSON');
  }
  if (data?.version !== 1 || data?.format !== 'not-miro')
    throw new Error('Нужна резервная копия Not Miro версии 1');
  const settings = settingsSchema.safeParse(data.settings);
  if (!settings.success) throw new Error('Некорректные настройки доски в файле');
  return { settings: settings.data, elements: validateElements(data.elements) };
}
