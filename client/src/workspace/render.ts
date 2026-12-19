import { richLayout } from './richText';
import { paintWidget } from '../boardTools/paint';
import type { BoardElement } from '../types';
import { bounds } from '../drawing/bounds';
import { paths } from '../drawing/paint';
import { drawBackground } from './background';
import { textLines, lineHeight } from './text';
import { intersects, pixelSize, type ExportOptions } from './plan';
import type { Rect, WorkspaceSettings } from './settings';

const xml = (s: string) =>
  s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const paint = (color?: string) =>
  color && /^[a-z\d#.,()%\s-]+$/i.test(color) && !/url/i.test(color) ? color : 'none';

function richSvg(el: BoardElement) {
  return richLayout(el)
    .ink.map(({ x, y, width, style, text }) => {
      const rect = style.highlight
        ? '<rect x="' +
          x +
          '" y="' +
          (y - style.fontSize) +
          '" width="' +
          width +
          '" height="' +
          style.fontSize * 1.18 +
          '" fill="' +
          paint(style.highlight) +
          '"/>'
        : '';
      return (
        rect +
        '<text xml:space="preserve" x="' +
        x +
        '" y="' +
        y +
        '" font-family="' +
        xml(style.fontFamily) +
        '" font-size="' +
        style.fontSize +
        '" fill="' +
        paint(style.color) +
        '" font-weight="' +
        (style.bold ? 'bold' : 'normal') +
        '" font-style="' +
        (style.italic ? 'italic' : 'normal') +
        '" text-decoration="' +
        (style.underline ? 'underline' : 'none') +
        '">' +
        xml(text) +
        '</text>'
      );
    })
    .join('');
}
export function svgElement(el: BoardElement, index: number) {
  let body: string;
  if (el.widget) {
    const w = el.width ?? 1,
      h = el.height ?? 1;
    const widget = el.widget;
    if (widget.kind === 'connector') {
      const [x, y, a, b] = el.points ?? [0, 0, w, h];
      body = `<line x1="${x}" y1="${y}" x2="${a}" y2="${b}" stroke="${paint(el.color)}" stroke-width="${el.strokeWidth}"/>`;
    } else {
      const c = document.createElement('canvas'),
        s = Math.min(2, 1200 / Math.max(w, h)),
        pad = widget.kind === 'frame' ? 30 : 0;
      c.width = Math.max(1, Math.ceil(w * s));
      c.height = Math.max(1, Math.ceil((h + pad) * s));
      const ctx = c.getContext('2d')!;
      ctx.scale(s, s);
      ctx.translate(0, pad);
      paintWidget(ctx, el);
      body = `<image y="${-pad}" width="${w}" height="${h + pad}" href="${c.toDataURL('image/png')}"/>`;
    }
  } else if (el.type === 'text' || el.type === 'sticky') {
    const size = el.fontSize || 16;
    body =
      (el.type === 'sticky'
        ? `<rect width="${el.width ?? 160}" height="${el.height ?? 120}" fill="${paint(el.fill || '#fef0af')}"/>`
        : '') +
      (el.richText
        ? richSvg(el)
        : `<text xml:space="preserve" font-size="${size}" font-family="${xml(el.fontFamily || 'Arial')}" fill="${paint(el.color)}">` +
          textLines(el)
            .map(
              (text, i) =>
                `<tspan x="0" y="${size * 0.85 + i * lineHeight(el)}">${xml(text)}</tspan>`,
            )
            .join('') +
          '</text>');
  } else if (el.type === 'image') {
    if (
      !el.imageUrl ||
      !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/i.test(el.imageUrl)
    )
      throw new Error('В доске есть неподдерживаемое изображение');
    body = `<image width="${el.width}" height="${el.height}" preserveAspectRatio="none" href="${el.imageUrl}"/>`;
  } else {
    body = paths(el)
      .map(
        (p) =>
          `<path d="${xml(p.d)}" fill="${paint(p.fill)}" stroke="${paint(p.stroke)}" stroke-width="${p.strokeWidth ?? 0}"` +
          ` opacity="${p.opacity ?? 1}" stroke-linecap="${p.lineCap ?? 'round'}" stroke-linejoin="round"` +
          (p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : '') +
          (el.type === 'region' ? ' fill-rule="evenodd"' : '') +
          '/>'
      )
      .join('');
  }
  if (el.masks?.length) {
    // User-space mask bounds work for paths with zero intrinsic width or height.
    const b = bounds(el);
    const r = Math.ceil(Math.hypot(b.x - el.x, b.y - el.y) + Math.hypot(b.width, b.height) + 2);
    const area = `x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}"`;
    const holes = el.masks
      .map(({ points, radius }) =>
        points.length === 2
          ? `<circle cx="${points[0]}" cy="${points[1]}" r="${radius}" fill="black"/>`
          : `<polyline points="${points.join(' ')}" fill="none" stroke="black" stroke-width="${radius * 2}" stroke-linecap="round" stroke-linejoin="round"/>`
      )
      .join('');
    body = `<defs><mask id="erase-${index}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="white"/>${holes}</mask></defs><g mask="url(#erase-${index})">${body}</g>`;
  }
  return `<g transform="translate(${el.x} ${el.y}) rotate(${el.rotation || 0})" opacity="${el.opacity ?? 1}">${body}</g>`;
}

export const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
export async function svgScene(
  elements: BoardElement[],
  rect: Rect,
  width: number,
  height: number,
  backdrop = '',
  signal?: AbortSignal,
  progress?: (p: number) => void
) {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${rect.x} ${rect.y} ${rect.width} ${rect.height}" preserveAspectRatio="none">`,
    backdrop,
  ];
  let length = 0;
  for (let i = 0; i < elements.length; i++) {
    if (i && i % 200 === 0) {
      progress?.(i / elements.length);
      await yieldFrame();
    }
    signal?.throwIfAborted();
    if (!intersects(bounds(elements[i]), rect)) continue;
    const node = svgElement(elements[i], i);
    length += node.length;
    if (length > 64 * 1024 * 1024)
      throw new Error(
        'Слишком много деталей. Выберите меньшую область или разбейте доску на листы.'
      );
    parts.push(node);
  }
  parts.push('</svg>');
  return new Blob(parts, { type: 'image/svg+xml;charset=utf-8' });
}

function backdropCanvas(
  rect: Rect,
  settings: WorkspaceSettings,
  options: ExportOptions,
  preview: boolean
) {
  const { width, height, scale } = pixelSize(rect, options.scale, preview);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось создать изображение');
  if (!options.transparent || ['jpeg', 'pdf', 'docx'].includes(options.format)) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
  }
  drawBackground(ctx, { x: -rect.x * scale, y: -rect.y * scale, scale }, width, height, settings, {
    grid: options.grid,
    background: options.background,
    export: true,
  });
  return { canvas, ctx };
}

export async function renderPage(
  elements: BoardElement[],
  rect: Rect,
  settings: WorkspaceSettings,
  options: ExportOptions,
  preview = false,
  signal?: AbortSignal,
  progress?: (p: number) => void
) {
  const { canvas, ctx } = backdropCanvas(rect, settings, options, preview);
  const url = URL.createObjectURL(
    await svgScene(elements, rect, canvas.width, canvas.height, '', signal, progress)
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    signal?.throwIfAborted();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function renderVector(
  elements: BoardElement[],
  rect: Rect,
  settings: WorkspaceSettings,
  options: ExportOptions,
  progress?: (p: number) => void
) {
  const { canvas } = backdropCanvas(rect, settings, options, false);
  const onlyColor =
    !options.grid &&
    settings.mode === 'infinite' &&
    (!options.background || ['white', 'plain'].includes(settings.texture) || !settings.intensity);
  const geometry = `x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}"`;
  const backdrop = onlyColor
    ? `<rect ${geometry} fill="${options.background ? paint(settings.background) : options.transparent ? 'none' : '#fff'}"/>`
    : `<image ${geometry} preserveAspectRatio="none" href="${canvas.toDataURL('image/png')}"/>`;
  return svgScene(elements, rect, canvas.width, canvas.height, backdrop, undefined, progress);
}

export function asBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 1): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.type !== type)
          reject(new Error('Браузер не поддерживает выбранный формат. Попробуйте PNG.'));
        else resolve(blob);
      },
      type,
      quality
    )
  );
}
