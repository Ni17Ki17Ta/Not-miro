import { checkOfficeArchive } from '../../../server/src/services/ooxml';
const PDF_MIME = 'application/pdf';
type Page = { jpeg: string; width: number; height: number };
const maxPages = 128;
function canvas(w: number, h: number, max = 980, upscale = false) {
  const c = document.createElement('canvas'),
    s = upscale ? max / Math.max(w, h) : Math.min(1, max / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(s, s);
  return {
    c,
    ctx,
    page: () => ({ jpeg: c.toDataURL('image/jpeg', 0.76).split(',')[1], width: w, height: h }),
  };
}
export function mimeFor(file: File) {
  return (
    file.type ||
    (/\.pdf$/i.test(file.name)
      ? PDF_MIME
      : /\.mp4$/i.test(file.name)
        ? 'video/mp4'
        : /\.mp3$/i.test(file.name)
          ? 'audio/mpeg'
          : 'application/octet-stream')
  );
}
export async function renderPdfPages(
  file: Blob,
  send: (page: Page, index: number, total: number) => Promise<void>
) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > maxPages) throw new Error('В документе больше 128 страниц');
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        view = page.getViewport({ scale: 1 });
      if (
        !Number.isFinite(view.width) ||
        !Number.isFinite(view.height) ||
        view.width < 1 ||
        view.height < 1
      )
        throw new Error('В PDF указан некорректный размер страницы');
      const { c, page: toPage } = canvas(view.width, view.height, 1440, true);
      const viewport = page.getViewport({ scale: c.width / view.width });
      const ctx = c.getContext('2d')!;
      ctx.resetTransform();
      await page.render({ canvasContext: ctx, viewport }).promise;
      await send(toPage(), i - 1, doc.numPages);
      page.cleanup();
      c.width = c.height = 1;
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'InvalidPDFException')
      throw new Error('PDF повреждён или имеет неверный формат');
    if (error instanceof Error && error.name === 'PasswordException')
      throw new Error('Для этого PDF требуется пароль');
    throw error;
  } finally {
    await task.destroy();
  }
}
const nodes = (root: ParentNode, tag: string) =>
  [...root.querySelectorAll('*')].filter((e) => e.localName === tag);
function parse(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Некорректный файл Office');
  return doc;
}
function wrap(ctx: CanvasRenderingContext2D, value: string, width: number) {
  const result: string[] = [];
  let row = '';
  for (const word of value.split(' ')) {
    if (row && ctx.measureText(row + ' ' + word).width > width) {
      result.push(row);
      row = word;
    } else row += (row ? ' ' : '') + word;
  }
  result.push(row);
  return result;
}
async function office(
  file: Blob,
  send: (page: Page, index: number, total: number) => Promise<void>
) {
  const { default: JSZip } = await import('jszip');
  const buffer = await file.arrayBuffer();
  checkOfficeArchive(buffer);
  const zip = await JSZip.loadAsync(buffer);
  const read = async (name: string) => zip.file(name)?.async('string');
  async function imagesFor(part: string) {
    const slash = part.lastIndexOf('/'),
      dir = part.slice(0, slash + 1);
    const rel = await read(dir + '_rels/' + part.slice(slash + 1) + '.rels');
    const lookup = new Map<string, string>();
    if (rel) {
      for (const entry of nodes(parse(rel), 'Relationship')) {
        const id = entry.getAttribute('Id'),
          target = entry.getAttribute('Target');
        if (!id || !target || entry.getAttribute('TargetMode') === 'External') continue;
        const stack: string[] = [];
        for (const piece of (target.startsWith('/') ? target.slice(1) : dir + target).split('/')) {
          if (piece === '..') stack.pop();
          else if (piece && piece !== '.') stack.push(piece);
        }
        const path = stack.join('/');
        if (/^(word|ppt)\/media\/[^/]+\.(png|jpe?g|gif|webp)$/i.test(path)) lookup.set(id, path);
      }
    }
    return async (id: string | null) => {
      const part = id && lookup.get(id);
      if (!part) return;
      const bytes = await zip.file(part)?.async('arraybuffer');
      if (!bytes || bytes.byteLength > 8 * 1024 * 1024) return;
      try {
        return await createImageBitmap(new Blob([bytes]));
      } catch {
        return undefined;
      }
    };
  }
  const ppt = await read('ppt/presentation.xml');
  if (!ppt) throw new Error('В файле отсутствует презентация PowerPoint');
  const pres = parse(ppt),
    sizeTag = nodes(pres, 'sldSz')[0];
  const w = Number(sizeTag?.getAttribute('cx') || 12192000) / 12700,
    h = Number(sizeTag?.getAttribute('cy') || 6858000) / 12700;
  if (w < 120 || h < 120 || w > 3000 || h > 3000) throw new Error('Неподдерживаемый размер слайда');
  const relationships = parse(
    (await read('ppt/_rels/presentation.xml.rels')) ?? '<Relationships/>'
  );
  const slideOrder = nodes(pres, 'sldId').map((e) => e.getAttribute('r:id'));
  const ids = new Map(
    nodes(relationships, 'Relationship').map((e) => [
      e.getAttribute('Id'),
      e.getAttribute('Target'),
    ])
  );
  const slides = slideOrder
    .map((id) => ids.get(id))
    .filter((name): name is string => !!name && /^slides\/slide\d+\.xml$/.test(name));
  if (!slides.length || slides.length > maxPages)
    throw new Error('Презентация должна содержать от 1 до 128 слайдов');
  for (const [i, name] of slides.entries()) {
    const doc = parse((await read('ppt/' + name)) ?? '<slide/>'),
      page = canvas(w, h);
    const image = await imagesFor('ppt/' + name);
    const bg = nodes(doc, 'bg')[0],
      bgColor = bg && nodes(bg, 'srgbClr')[0]?.getAttribute('val');
    if (bgColor && /^[a-f0-9]{6}$/i.test(bgColor)) {
      page.ctx.fillStyle = '#' + bgColor;
      page.ctx.fillRect(0, 0, w, h);
    }
    for (const shape of nodes(doc, 'spTree')[0]?.children ?? []) {
      if (shape.localName !== 'sp' && shape.localName !== 'pic') continue;
      const off = nodes(shape, 'off')[0],
        ext = nodes(shape, 'ext')[0];
      const x = Number(off?.getAttribute('x') || 450000) / 12700,
        y = Number(off?.getAttribute('y') || 450000) / 12700;
      const width = Number(ext?.getAttribute('cx') || w * 12700 - 900000) / 12700;
      const height = Number(ext?.getAttribute('cy') || 900000) / 12700;
      if (shape.localName === 'pic') {
        const bitmap = await image(nodes(shape, 'blip')[0]?.getAttribute('r:embed') ?? null);
        if (bitmap) {
          page.ctx.drawImage(bitmap, x, y, width, height);
          bitmap.close();
        }
        continue;
      }
      const props = nodes(shape, 'spPr')[0],
        fill =
          props?.children && [...props.children].find((node) => node.localName === 'solidFill');
      const surface = fill && nodes(fill, 'srgbClr')[0]?.getAttribute('val');
      if (surface && /^[a-f0-9]{6}$/i.test(surface)) {
        page.ctx.fillStyle = '#' + surface;
        page.ctx.fillRect(x, y, width, height);
      }
      const color = nodes(shape, 'rPr')
        .flatMap((node) => nodes(node, 'srgbClr'))[0]
        ?.getAttribute('val');
      let top = y;
      for (const paragraph of nodes(shape, 'p')) {
        const value = nodes(paragraph, 't')
          .map((t) => t.textContent)
          .join('');
        const font = Math.min(
          72,
          Number(nodes(paragraph, 'rPr')[0]?.getAttribute('sz') || 2000) / 100
        );
        page.ctx.font = font + 'px Arial';
        page.ctx.fillStyle = color && /^[a-f0-9]{6}$/i.test(color) ? '#' + color : '#272625';
        for (const row of wrap(page.ctx, value, width)) {
          page.ctx.fillText(row, x, top + font, width);
          top += font * 1.25;
        }
      }
    }
    await send(page.page(), i, slides.length);
    page.c.width = 1;
  }
}
export async function makePreviews(
  file: File,
  send: (page: Page, index: number, total: number) => Promise<void>
) {
  if (/^image\/(png|jpeg|webp|gif)$/.test(mimeFor(file))) {
    const bitmap = await createImageBitmap(file);
    try {
      const p = canvas(bitmap.width, bitmap.height);
      p.ctx.drawImage(bitmap, 0, 0);
      await send(p.page(), 0, 1);
    } finally {
      bitmap.close();
    }
    return;
  }
  if (/\.pdf$/i.test(file.name) || file.type === PDF_MIME) return renderPdfPages(file, send);
  if (/\.pptx$/i.test(file.name)) return office(file, send);
}
