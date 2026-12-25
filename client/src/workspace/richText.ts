import type { BoardElement as Element } from '../types';
import type { InlineStyle, ParagraphStyle, RichText } from '../../../server/src/socket/richText';

type Run = NonNullable<RichText['runs']>[number];
type Style = InlineStyle & { fontFamily: string; fontSize: number; color: string };
export type TextRange = { start: number; end: number };
export const fonts = ['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana'];

const same = (a: InlineStyle, b: InlineStyle) =>
  Object.keys(a).length === Object.keys(b).length &&
  (Object.keys(a) as (keyof InlineStyle)[]).every((key) => a[key] === b[key]);

function append(runs: Run[], run: Run) {
  if (run.end <= run.start || !Object.keys(run.style).length) return;
  const last = runs.at(-1);
  if (last?.end === run.start && same(last.style, run.style)) last.end = run.end;
  else runs.push(run);
}

export function textStyle(el: Element, offset?: number): Style {
  const runs = el.richText?.runs;
  const segment =
    offset === undefined ? undefined : runs?.find((run) => offset >= run.start && offset < run.end);
  return {
    fontFamily: el.fontFamily ?? 'Arial',
    fontSize: el.fontSize ?? 16,
    color: el.color,
    ...el.richText?.style,
    ...segment?.style,
  };
}

export const paragraphIndex = (text: string, offset: number) =>
  text.slice(0, offset).split('\n').length - 1;

export function styleText(el: Element, range: TextRange | undefined, patch: InlineStyle): Element {
  const rich = el.richText ?? {},
    previous = rich.runs ?? [],
    runs: Run[] = [];
  if (!range) {
    for (const run of previous) {
      const style = { ...run.style };
      for (const key of Object.keys(patch) as (keyof InlineStyle)[]) delete style[key];
      append(runs, { ...run, style });
    }
    return { ...el, richText: { ...rich, style: { ...rich.style, ...patch }, runs } };
  }
  const edges = [
    ...new Set([
      0,
      range.start,
      range.end,
      el.text?.length ?? 0,
      ...previous.flatMap((r) => [r.start, r.end]),
    ]),
  ].sort((a, b) => a - b);
  let cursor = 0;
  for (let i = 0; i < edges.length - 1; i++) {
    const start = edges[i],
      end = edges[i + 1];
    while (previous[cursor] && previous[cursor].end <= start) cursor++;
    const style = previous[cursor]?.start <= start ? previous[cursor].style : {};
    append(runs, {
      start,
      end,
      style: start >= range.start && end <= range.end ? { ...style, ...patch } : style,
    });
  }
  return { ...el, richText: { ...rich, runs } };
}

export function styleParagraphs(
  el: Element,
  range: TextRange | undefined,
  patch: ParagraphStyle,
): Element {
  const text = el.text ?? '';
  const first = range ? paragraphIndex(text, range.start) : 0;
  const last = range
    ? paragraphIndex(text, Math.max(range.start, range.end - 1))
    : paragraphIndex(text, text.length);
  const paragraphs = { ...el.richText?.paragraphs };
  for (let i = first; i <= last; i++) paragraphs[i] = { ...paragraphs[i], ...patch };
  return { ...el, richText: { ...el.richText, paragraphs } };
}

export function replaceText(el: Element, next: string, selection?: TextRange): Element {
  const prev = el.text ?? '',
    rich = el.richText;
  if (!rich || prev === next) return { ...el, text: next };
  let start = 0,
    end = prev.length,
    newEnd = next.length;
  const oldSuffix = selection ? prev.slice(selection.end) : '';
  if (
    selection &&
    next.startsWith(prev.slice(0, selection.start)) &&
    next.endsWith(oldSuffix) &&
    next.length >= selection.start + oldSuffix.length
  ) {
    start = selection.start;
    end = selection.end;
    newEnd = next.length - oldSuffix.length;
  } else {
    while (start < Math.min(end, newEnd) && prev[start] === next[start]) start++;
    while (end > start && newEnd > start && prev[end - 1] === next[newEnd - 1]) {
      end--;
      newEnd--;
    }
  }
  const runs: Run[] = [],
    old = rich.runs ?? [],
    delta = newEnd - end;
  for (const run of old) append(runs, { ...run, end: Math.min(start, run.end) });
  const neighbor = old.find(
    (run) => Math.max(0, start - 1) >= run.start && Math.max(0, start - 1) < run.end,
  );
  if (neighbor) append(runs, { start, end: newEnd, style: neighbor.style });
  for (const run of old)
    append(runs, { ...run, start: Math.max(end, run.start) + delta, end: run.end + delta });
  const first = paragraphIndex(prev, start),
    last = paragraphIndex(prev, end),
    newLast = paragraphIndex(next, newEnd);
  const paragraphs: Record<string, ParagraphStyle> = {};
  for (const [key, value] of Object.entries(rich.paragraphs ?? {})) {
    const index = Number(key);
    if (index <= first) paragraphs[index] = value;
    if (index > last) paragraphs[index + newLast - last] = value;
  }
  for (let i = first + 1; i <= newLast; i++)
    if (paragraphs[first]) paragraphs[i] = paragraphs[first];
  return { ...el, text: next, richText: { ...rich, runs, paragraphs } };
}

export function richParagraphs(el: Element) {
  let offset = 0,
    number = 0;
  return (el.text ?? '').split('\n').map((text, index) => {
    const paragraph = el.richText?.paragraphs?.[index] ?? {};
    number = paragraph.list === 'number' ? number + 1 : 0;
    const prefix = number ? number + '. ' : paragraph.list === 'bullet' ? '• ' : '';
    const end = offset + text.length;
    const runs = el.richText?.runs ?? [];
    const edges = [
      offset,
      ...runs.flatMap((run) => [run.start, run.end]).filter((at) => at > offset && at < end),
      end,
    ];
    const parts = edges
      .slice(0, -1)
      .map((start, i) => ({
        text: text.slice(start - offset, edges[i + 1] - offset),
        style: textStyle(el, start),
      }));
    offset = end + 1;
    return { paragraph, prefix, parts };
  });
}

export const canvasFont = (style: Style) =>
  (style.italic ? 'italic ' : '') +
  (style.bold ? 'bold ' : '') +
  style.fontSize +
  'px ' +
  (style.fontFamily.includes(',')
    ? style.fontFamily
    : '"' + style.fontFamily.replace(/["\\]/g, '') + '"');

type Ink = { text: string; style: Style; x: number; y: number; width: number };
let measure: CanvasRenderingContext2D | null = null;
const layouts = new WeakMap<Element, { ink: Ink[]; width: number; height: number }>();
export function richLayout(el: Element) {
  const cached = layouts.get(el);
  if (cached) return cached;
  const fallback = textStyle(el),
    ink: Ink[] = [];
  if (typeof document !== 'undefined')
    measure ??= document.createElement('canvas').getContext('2d');
  const limit = Math.abs(el.width ?? 0) || Infinity;
  let y = 0,
    maxWidth = 0;
  const size = (text: string, style: Style) => {
    if (!measure) return text.length * style.fontSize * 0.6;
    measure.font = canvasFont(style);
    return measure.measureText(text).width;
  };
  for (const { paragraph, prefix, parts } of richParagraphs(el)) {
    const indent = prefix ? size(prefix, fallback) : 0;
    let x = 0,
      height = fallback.fontSize,
      row: Omit<Ink, 'y'>[] = [];
    const flush = () => {
      const used = x;
      const shift =
        limit === Infinity
          ? 0
          : paragraph.align === 'right'
            ? limit - used
            : paragraph.align === 'center'
              ? (limit - used) / 2
              : 0;
      for (const part of row) ink.push({ ...part, x: part.x + Math.max(0, shift), y: y + height });
      maxWidth = Math.max(maxWidth, used);
      y += height * 1.25;
      x = indent;
      height = fallback.fontSize;
      row = [];
    };
    if (prefix) {
      row.push({ text: prefix, style: fallback, x: 0, width: indent });
      x = indent;
    }
    const place = (text: string, style: Style, width: number) => {
      row.push({ text, style, width, x });
      x += width;
      height = Math.max(height, style.fontSize);
    };
    for (const part of parts) {
      for (const token of part.text.match(/\s+|\S+/gu) ?? []) {
        const width = size(token, part.style);
        if (x > indent && x + width > limit) {
          flush();
          if (!token.trim()) continue;
        }
        if (width <= limit - indent || token.length <= 1) {
          place(token, part.style, width);
          continue;
        }
        for (const letter of token) {
          const width = size(letter, part.style);
          if (x > indent && x + width > limit) flush();
          place(letter, part.style, width);
        }
      }
    }
    flush();
  }
  const result = { ink, width: maxWidth, height: y };
  if (measure) layouts.set(el, result);
  return result;
}

export function paintRichText(ctx: CanvasRenderingContext2D, el: Element) {
  ctx.textBaseline = 'alphabetic';
  for (const run of richLayout(el).ink) {
    const { x, y, width, style, text } = run;
    if (style.highlight) {
      ctx.fillStyle = style.highlight;
      ctx.fillRect(x, y - style.fontSize, width, style.fontSize * 1.18);
    }
    ctx.font = canvasFont(style);
    ctx.fillStyle = style.link ? '#285d9f' : style.color;
    ctx.fillText(text, x, y);
    if (style.underline || style.link)
      ctx.fillRect(x, y + style.fontSize * 0.12, width, Math.max(1, style.fontSize * 0.06));
  }
}
