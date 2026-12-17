import { makePlan, type ExportInput, type ExportOptions } from '../workspace/plan';
import { asBlob, renderPage, renderVector, yieldFrame } from '../workspace/render';
import { backupBlob } from '../workspace/backup';

export async function exportBoard(input: ExportInput, options: ExportOptions, progress: (fraction: number) => void): Promise<Blob> {
  const { tiles, elements, rect } = makePlan(input, options);
  const { settings } = input;
  progress(0.01);
  await yieldFrame();
  switch (options.format) {
    case 'json': return backupBlob(elements, settings);
    case 'svg': return renderVector(elements, rect, settings, options, progress);
    case 'docx':
    case 'pdf': {
      const { makeDocument } = await import('../workspace/documents');
      // PDF and DOCX encoders keep page resources until the document is packed.
      const perPageBudget = 72_000_000 / tiles.length;
      let totalBytes = 0;
      return makeDocument(options, elements, tiles.length, async index => {
        progress((index + 0.1) / tiles.length);
        await yieldFrame();
        const tile = tiles[index];
        const scale = Math.min(options.scale, Math.sqrt(perPageBudget / tile.width / tile.height));
        const canvas = await renderPage(elements, tile, settings, { ...options, scale });
        const { width, height } = canvas;
        const blob = await asBlob(canvas);
        canvas.width = canvas.height = 1;
        totalBytes += blob.size;
        if (totalBytes > 96 * 1024 * 1024) throw new Error('Файл слишком большой. Попробуйте меньший масштаб или меньше страниц.');
        return { width, height, bytes: new Uint8Array(await blob.arrayBuffer()) };
      });
    }
    default: {
      const canvas = await renderPage(elements, rect, settings, options, false, undefined, progress);
      return asBlob(canvas, 'image/' + options.format, options.quality);
    }
  }
}

export function downloadBlob(blob: Blob, title: string, extension: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const name = title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || 'Доска';
  link.download = extension ? name + '.' + extension : name;
  link.href = href; document.body.append(link); link.click(); link.remove();
  // Allow the browser to start reading the URL before releasing it.
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
