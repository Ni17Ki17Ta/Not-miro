import { isBoardBackup } from '../workspace/backup';
import type { BoardElement } from '../types';
import { validateElements } from '../utils/validation';
import { defaultSettings, settingsSchema, type WorkspaceSettings } from '../workspace/settings';
type Result = { elements: BoardElement[]; skipped: string[]; settings: WorkspaceSettings };
const asNumber = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(-1e7, Math.min(1e7, value))
    : fallback;
function textOf(value: unknown) {
  if (typeof value !== 'string') return '';
  const safe = value.replace(/<\/(?:p|li|h[1-6])>|<br\s*\/?>/gi, '\n');
  const inert = new DOMParser().parseFromString(safe, 'text/html');
  return (inert.body.textContent ?? '').trim().slice(0, 20000);
}

export async function readStructuredBoard(file: File, source: 'miro' | 'holst'): Promise<Result> {
  if (file.size > 32 * 1024 * 1024)
    throw new Error('Файл слишком большой. Ограничение для JSON — 32 МБ.');
  const raw = JSON.parse(await file.text());
  if (isBoardBackup(raw)) {
    const settings = settingsSchema.safeParse(raw.settings);
    return {
      elements: validateElements(raw.elements),
      skipped: [],
      settings: settings.success ? settings.data : defaultSettings,
    };
  }
  if (source !== 'miro' || !Array.isArray(raw?.data))
    throw new Error('Ожидается JSON списка элементов из официального Miro REST API.');
  if (raw.data.length > 10000) throw new Error('В одном файле может быть до 10 000 объектов.');
  const items = raw.data.filter((item: unknown) => item && typeof item === 'object');
  const ids = new Map<string, string>(
    items.map((e: { id: string }) => [e.id, crypto.randomUUID()])
  );
  const skipped = new Set<string>(),
    elements: BoardElement[] = [];
  const shapes: Record<string, string> = {
    rectangle: 'rect',
    round_rectangle: 'rounded',
    circle: 'ellipse',
    triangle: 'triangle',
    rhombus: 'diamond',
    parallelogram: 'parallelogram',
    trapezoid: 'trapezoid',
    star: 'star',
    pentagon: 'pentagon',
    hexagon: 'hexagon',
  };
  for (const [index, e] of items.entries()) {
    if (!e.id || typeof e.id !== 'string') continue;
    const width = Math.max(1, asNumber(e.geometry?.width, 240)),
      height = Math.max(1, asNumber(e.geometry?.height, 120));
    const x = asNumber(e.position?.x, 0) - width / 2,
      y = asNumber(e.position?.y, 0) - height / 2;
    const base: BoardElement = {
      id: ids.get(e.id)!,
      type: 'shape',
      x,
      y,
      width,
      height,
      rotation: asNumber(e.geometry?.rotation, 0),
      color:
        typeof e.style?.borderColor === 'string' ? e.style.borderColor.slice(0, 80) : '#302e2b',
      fill: typeof e.style?.fillColor === 'string' ? e.style.fillColor.slice(0, 80) : 'transparent',
      strokeWidth: Math.min(60, Math.max(1, Number(e.style?.borderWidth) || 2)),
      zIndex: 9 - (index / Math.max(1, items.length)) * 7,
      createdBy: '',
      version: 1,
      updatedAt: Date.now(),
      frameId: ids.get(e.parent?.id),
    };
    const value = textOf(e.data?.content ?? e.data?.title);
    if (e.type === 'frame')
      elements.push({
        ...base,
        type: 'widget',
        frameId: undefined,
        zIndex: 10,
        widget: {
          kind: 'frame',
          title: value.slice(0, 200) || 'Фрейм',
          format: 'free',
          hidden: false,
        },
      });
    else if (e.type === 'text' || e.type === 'sticky_note')
      elements.push({
        ...base,
        type: e.type === 'text' ? 'text' : 'sticky',
        text: value,
        fontSize: Math.max(6, Math.min(300, Number(e.style?.fontSize) || 17)),
        color: '#302e2b',
      });
    else if (e.type === 'shape') {
      const shape = shapes[e.data?.shape];
      if (!shape) {
        skipped.add('Фигура ' + String(e.data?.shape || 'без типа'));
        continue;
      }
      elements.push({ ...base, shape });
      if (value)
        elements.push({
          ...base,
          id: crypto.randomUUID(),
          type: 'text',
          x: x + 12,
          y: y + 12,
          width: Math.max(1, width - 24),
          text: value,
          fontSize: 16,
          zIndex: Math.max(1, base.zIndex - 0.001),
        });
    } else if (e.type === 'connector') {
      const start = ids.get(e.startItem?.id),
        end = ids.get(e.endItem?.id);
      if (!start || !end) {
        skipped.add('Соединители без обоих объектов');
        continue;
      }
      elements.push({
        ...base,
        type: 'widget',
        points: [0, 0, width, height],
        widget: { kind: 'connector', start, end, direction: 'end' },
      });
    } else if (
      e.type === 'image' &&
      typeof e.data?.imageUrl === 'string' &&
      /^data:image\/(?:png|jpeg|webp|gif);base64,/.test(e.data.imageUrl) &&
      e.data.imageUrl.length < 2100000
    ) {
      elements.push({ ...base, type: 'image', imageUrl: e.data.imageUrl });
    } else
      skipped.add(
        ({ image: 'Изображения с внешними ссылками' } as Record<string, string>)[e.type] ??
          String(e.type || 'Неизвестный тип').slice(0, 80)
      );
  }
  if (raw.cursor) skipped.add('Дополнительные страницы ответа API');
  const supported = new Set(elements.map((el) => el.id));
  const result = elements.filter((el) => {
    const widget = el.widget;
    if (
      widget?.kind === 'connector' &&
      (!supported.has(widget.start!) || !supported.has(widget.end!))
    ) {
      skipped.add('Связи с неподдерживаемыми объектами');
      return false;
    }
    return true;
  });
  return { elements: validateElements(result), skipped: [...skipped], settings: defaultSettings };
}

export type StagedImport = { file: File; source: 'miro' | 'holst'; structured?: Result };
const waiting = new Map<string, StagedImport>();
export function stageImport(boardId: string, job: StagedImport) {
  waiting.set(boardId, job);
}
export function takeImport(boardId: string) {
  const job = waiting.get(boardId);
  waiting.delete(boardId);
  return job;
}
