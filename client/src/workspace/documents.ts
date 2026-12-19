import { richParagraphs } from './richText';
import type { BoardElement } from '../types';
import { printSize, type ExportOptions } from './plan';
import type { ISectionOptions } from 'docx';

export type DocumentPage = { bytes: Uint8Array; width: number; height: number };
export async function makeDocument(
  options: ExportOptions,
  elements: BoardElement[],
  pages: number,
  nextPage: (index: number) => Promise<DocumentPage>
) {
  const size = printSize(options);
  const { width, height, margin, innerWidth, innerHeight } = size;
  const landscape = width > height;
  const fit = (page: DocumentPage, availableHeight = innerHeight) => {
    const ratio = Math.min(innerWidth / page.width, availableHeight / page.height);
    return { width: page.width * ratio, height: page.height * ratio };
  };
  if (options.format === 'pdf') {
    const { jsPDF } = await import('jspdf');
    const orientation = landscape ? 'landscape' : 'portrait';
    const pdf = new jsPDF({ unit: 'mm', format: [width, height], orientation, compress: true });
    for (let i = 0; i < pages; i++) {
      if (i) pdf.addPage([width, height], orientation);
      const page = await nextPage(i);
      const box = fit(page);
      pdf.addImage(
        page.bytes,
        'PNG',
        (width - box.width) / 2,
        (height - box.height) / 2,
        box.width,
        box.height,
        undefined,
        'FAST'
      );
    }
    return pdf.output('blob');
  }
  const { Document, ImageRun, Paragraph, Packer, TextRun, PageOrientation, AlignmentType } =
    await import('docx');
  const twips = (mm: number) => Math.round((mm * 1440) / 25.4);
  const edges = twips(margin);
  const properties = {
    page: {
      size: {
        // docx swaps width and height when creating a landscape section.
        width: twips(Math.min(width, height)),
        height: twips(Math.max(width, height)),
        orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
      },
      margin: { top: edges, right: edges, bottom: edges, left: edges, header: 0, footer: 0 },
    },
  };
  const sections: ISectionOptions[] = [];
  for (let i = 0; i < pages; i++) {
    const page = await nextPage(i);
    const box = fit(page, innerHeight - 4); // leave room for Word's paragraph end mark
    const picture = new ImageRun({
      type: 'png',
      data: page.bytes,
      transformation: {
        width: Math.floor((box.width * 96) / 25.4),
        height: Math.floor((box.height * 96) / 25.4),
      },
      altText: { title: 'Доска', description: 'Страница ' + (i + 1), name: 'Страница ' + (i + 1) },
    });
    sections.push({
      properties,
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [picture],
          spacing: { before: 0, after: 0 },
        }),
      ],
    });
  }
  const texts = elements.filter(
    (el) => (el.type === 'text' || el.type === 'sticky') && el.text && !el.masks?.length
  );
  if (options.editable && texts.length) {
    const children = [
      new Paragraph({ children: [new TextRun({ text: 'Текст с доски', bold: true, size: 32 })] }),
    ];
    for (const el of texts.sort((a, b) => a.y - b.y || a.x - b.x)) {
      for (const { paragraph, prefix, parts } of richParagraphs(el)) {
        const runs = parts.map(
          ({ text, style }) =>
            new TextRun({
              text,
              font: style.fontFamily,
              size: Math.round(style.fontSize * 1.5),
              color: /^#[0-9a-f]{6}$/i.test(style.color) ? style.color.slice(1) : undefined,
              bold: style.bold,
              italics: style.italic,
              underline: style.underline ? {} : undefined,
              shading: style.highlight ? { fill: style.highlight.slice(1) } : undefined,
            }),
        );
        if (prefix) runs.unshift(new TextRun(prefix));
        children.push(new Paragraph({ alignment: paragraph.align ?? 'left', children: runs }));
      }
    }
    sections.push({ properties, children });
  }
  return Packer.toBlob(new Document({ sections }));
}
