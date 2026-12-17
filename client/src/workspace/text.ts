import type { BoardElement } from '../types';

const cache = new WeakMap<BoardElement, string[]>();
let ctx: CanvasRenderingContext2D | null;
export const lineHeight = (element: BoardElement) => (element.fontSize || 16) * 1.25;

export function textLines(el: BoardElement): string[] {
  const cached = cache.get(el);
  if (cached) return cached;
  const lines = (el.text ?? '').split(/\r?\n/);
  const width = Math.abs(el.width || 0);
  if (!width || typeof document === 'undefined') return lines;
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return lines;
  ctx.font = (el.fontSize || 16) + 'px ' + (el.fontFamily || 'Arial');
  const output: string[] = [];
  for (const line of lines) {
    if (ctx.measureText(line).width <= width) {
      output.push(line);
      continue;
    }
    let current = '';
    for (const token of line.split(/(\s+)/u)) {
      if (ctx.measureText(current + token).width <= width) {
        current += token;
        continue;
      }
      if (current) {
        output.push(current.trimEnd());
        current = '';
      }
      if (!token.trim()) continue;
      for (const glyph of token) {
        if (current && ctx.measureText(current + glyph).width > width) {
          output.push(current);
          current = '';
        }
        current += glyph;
      }
    }
    if (current) output.push(current);
  }
  cache.set(el, output);
  return output;
}
