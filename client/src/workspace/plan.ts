import { connectorPoints, contents, shown } from '../boardTools/model';
import type { BoardElement } from '../types';
import { bounds } from '../drawing/bounds';
import { pageRect, papers, type Rect, type WorkspaceSettings } from './settings';

export const formats = {
  png: 'PNG',
  jpeg: 'JPEG',
  webp: 'WebP',
  pdf: 'PDF',
  docx: 'DOCX',
  svg: 'SVG',
  json: 'JSON',
};
export type Format = keyof typeof formats;
export const scopes = {
  board: 'Вся доска',
  view: 'Видимая область',
  selected: 'Выделенные объекты',
  area: 'Прямоугольная область',
  page: 'Одна страница',
  pages: 'Все страницы',
};
export type Scope = keyof typeof scopes;
export interface ExportOptions {
  format: Format;
  scope: Scope;
  page: number;
  scale: number;
  quality: number;
  background: boolean;
  grid: boolean;
  transparent: boolean;
  paper: WorkspaceSettings['paper'] | 'custom';
  landscape: boolean;
  margin: number;
  customWidth: number;
  customHeight: number;
  split: boolean;
  editable: boolean;
}
export interface ExportInput {
  settings: WorkspaceSettings;
  elements: BoardElement[];
  visible: Rect;
  area?: Rect;
  selectedIds: string[];
}

export function printSize(options: ExportOptions) {
  const [a, b] =
    options.paper === 'custom'
      ? [options.customWidth, options.customHeight]
      : papers[options.paper];
  const width = options.landscape ? Math.max(a, b) : Math.min(a, b);
  const height = options.landscape ? Math.min(a, b) : Math.max(a, b);
  const margin = Math.min(options.margin, Math.floor(Math.min(width, height) / 3));
  return {
    width,
    height,
    margin,
    innerWidth: width - margin * 2,
    innerHeight: height - margin * 2,
  };
}

export function contentRect(elements: BoardElement[], padding = 24): Rect {
  if (!elements.length) throw new Error('В выбранной области нет объектов');
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const element of elements) {
    const rect = bounds(element);
    x = Math.min(x, rect.x);
    y = Math.min(y, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return {
    x: x - padding,
    y: y - padding,
    width: Math.max(1, right - x) + 2 * padding,
    height: Math.max(1, bottom - y) + 2 * padding,
  };
}

export const intersects = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

export function makePlan(input: ExportInput, options: ExportOptions) {
  const { settings, area, selectedIds, visible } = input;
  const { scope, page } = options;
  const document = options.format === 'pdf' || options.format === 'docx';
  const selection = new Set(selectedIds);
  const map = new Map(input.elements.map((el) => [el.id, el]));
  const elements = (scope === 'selected' ? contents(map, [...selection]) : shown(map)).map((el) => {
    if (el.widget?.kind !== 'connector' || options.format === 'json') return el;
    const [a, b] = connectorPoints(el, map);
    return { ...el, x: a.x, y: a.y, points: [0, 0, b.x - a.x, b.y - a.y] };
  });
  if (scope === 'area' && !area) throw new Error('Выберите область на доске');
  const first = pageRect(settings, 0),
    last = pageRect(settings, settings.pages - 1);
  const pages = { ...first, height: last.y + last.height };
  const rect =
    scope === 'area'
      ? area!
      : scope === 'view'
        ? visible
        : scope === 'page'
          ? pageRect(settings, page)
          : scope === 'pages'
            ? pages
            : scope === 'board' && !elements.length
              ? visible
              : contentRect(elements);
  if (
    ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
    rect.width <= 0 ||
    rect.height <= 0
  )
    throw new Error('Проверьте размер области');
  let tiles = [rect];
  if (scope === 'pages' && document) {
    tiles = Array.from({ length: settings.pages }, (_, index) => pageRect(settings, index));
  } else if (document && options.split && scope !== 'page') {
    const { innerWidth, innerHeight } = printSize(options);
    const width = (innerWidth * 96) / 25.4,
      height = (innerHeight * 96) / 25.4;
    const nx = Math.ceil(rect.width / width),
      ny = Math.ceil(rect.height / height);
    if (nx * ny > 100)
      throw new Error('Больше 100 страниц. Уменьшите область или выберите «На одном листе».');
    tiles = Array.from({ length: nx * ny }, (_, i) => ({
      x: rect.x + (i % nx) * width,
      y: rect.y + Math.floor(i / nx) * height,
      width,
      height,
    }));
  }
  return {
    tiles,
    rect,
    elements: elements
      .filter((e) => intersects(rect, bounds(e)))
      .sort(
        (a, b) =>
          Number(b.widget?.kind === 'frame') - Number(a.widget?.kind === 'frame') ||
          (b.zIndex ?? 5) - (a.zIndex ?? 5)
      ),
  };
}

export function pixelSize(rect: Rect, scale: number, preview = false) {
  const max = preview ? 900 : 8192;
  const budget = preview ? 500_000 : 16_000_000;
  const ratio = Math.min(
    scale,
    max / rect.width,
    max / rect.height,
    Math.sqrt(budget / rect.width / rect.height)
  );
  return {
    width: Math.max(1, Math.floor(rect.width * ratio)),
    height: Math.max(1, Math.floor(rect.height * ratio)),
    scale: ratio,
  };
}
