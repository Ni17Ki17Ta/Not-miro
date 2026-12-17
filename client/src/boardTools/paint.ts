import { timelineScale } from './model';
import type { BoardElement as El } from '../types';
import { connectorPoints } from './model';
import { bounds } from '../drawing/bounds';

export const wheelColors = [
  '#82916d',
  '#c69b81',
  '#c7b37a',
  '#93aab7',
  '#b894a3',
  '#7c9a8d',
  '#b3a68f',
  '#8793b9',
];
export const iconPaths: Record<string, string> = {
  sparkles: 'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z',
  star: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  check: 'M3 12l6 6L21 6',
  heart: 'M12 21L3 12C-2 5 7 0 12 7c5-7 14-2 9 5z',
  flag: 'M5 22V3h14l-3.5 5L19 13H5',
  lightbulb: 'M9 19h6m-5 3h4M8 16c0-2-3-3-3-7a7 7 0 0114 0c0 4-3 5-3 7z',
  person: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM3 21c0-10 18-10 18 0',
  book: 'M12 5C8 2 4 2 2 4v15c4-2 8-2 10 1 2-3 6-3 10-1V4c-2-2-6-2-10 1v15',
  pin: 'M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1114 0zM14 9a2 2 0 11-4 0 2 2 0 014 0z',
  bolt: 'M13 2L4 14h7l-1 8 10-12h-8z',
  target: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0zM17 12a5 5 0 11-10 0 5 5 0 0110 0z',
  clock: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0zM12 6v6l4 2',
};
function line(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  size = 14,
  color = '#302e2b',
  bold = false
) {
  if (width < 1) return;
  ctx.font = (bold ? '600 ' : '') + size + 'px Arial';
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, width);
}
function rowText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  size = 14,
  limit = 9
) {
  for (const [i, s] of value.split('\n').slice(0, limit).entries()) {
    const heading = /^#{1,3} /.test(s);
    line(
      ctx,
      s
        .replace(/^#{1,3} /, '')
        .replace(/^- \[ \] /, '☐ ')
        .replace(/^- \[x\] /i, '☑ ')
        .replace(/^- /, '• '),
      x,
      y + i * (size + 7),
      width,
      heading ? size + 3 : size,
      '#302e2b',
      heading
    );
  }
}
function rounded(ctx: CanvasRenderingContext2D, w: number, h: number, fill: string) {
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, Math.min(14, w / 2, h / 2));
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#ded7d0';
  ctx.lineWidth = 1;
  ctx.stroke();
}
export function paintConnector(ctx: CanvasRenderingContext2D, el: El, items: Map<string, El>) {
  const widget = el.widget;
  if (widget?.kind !== 'connector') return;
  const [a, b] = connectorPoints(el, items);
  ctx.strokeStyle = el.color;
  ctx.lineWidth = el.strokeWidth || 2;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  const marker = (p: typeof a, q: typeof b) => {
    const angle = Math.atan2(q.y - p.y, q.x - p.x);
    for (const delta of [-0.5, 0.5]) {
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 12 * Math.cos(angle + delta), p.y + 12 * Math.sin(angle + delta));
    }
  };
  if (widget.direction === 'both' || widget.direction === 'start') marker(a, b);
  if (widget.direction === 'both' || widget.direction === 'end') marker(b, a);
  ctx.stroke();
}
export function paintMindEdges(ctx: CanvasRenderingContext2D, items: El[], map: Map<string, El>) {
  ctx.save();
  ctx.strokeStyle = '#878b73';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const el of items) {
    if (el.widget?.kind !== 'mind' || !el.widget.parent) continue;
    const p = map.get(el.widget.parent);
    if (!p) continue;
    const x = p.x + (p.width ?? 0) / 2,
      y = p.y + (p.height ?? 0) / 2;
    const xx = el.x + (el.width ?? 0) / 2,
      yy = el.y + (el.height ?? 0) / 2;
    ctx.moveTo(x, y);
    ctx.bezierCurveTo((x + xx) / 2, y, (x + xx) / 2, yy, xx, yy);
  }
  ctx.stroke();
  ctx.restore();
}
export function paintWidget(ctx: CanvasRenderingContext2D, el: El) {
  const widget = el.widget,
    w = el.width ?? 200,
    h = el.height ?? 120;
  if (!widget || widget.kind === 'connector') return;
  const fill = el.fill && el.fill !== 'transparent' ? el.fill : '#fffdfb';
  if (widget.kind === 'frame') {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a69d90';
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, w, h);
    ctx.font = '600 13px Arial';
    const title = widget.title + (widget.hidden ? ' · скрыт' : '');
    const tw = Math.min(Math.max(80, w), ctx.measureText(title).width + 20);
    ctx.fillStyle = '#655e51';
    ctx.beginPath();
    ctx.roundRect(0, -29, tw, 23, 5);
    ctx.fill();
    line(ctx, title, 9, -24, tw - 16, 13, '#fffdfb', true);
    return;
  }
  if (widget.kind === 'icon') {
    const scale = Math.min(w, h) / 26;
    ctx.scale(scale, scale);
    ctx.translate(1, 1);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = 1.65;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(new Path2D(iconPaths[widget.icon]));
    return;
  }
  if (widget.kind === 'dice') {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    const elapsed = Date.now() - widget.rolledAt;
    if (elapsed >= 0 && elapsed < 650) ctx.rotate(elapsed / 90);
    ctx.scale(w / 100, h / 100);
    const color = el.fill && el.fill !== 'transparent' ? el.fill : '#899472';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-44, -27);
    ctx.lineTo(0, -44);
    ctx.lineTo(44, -25);
    ctx.lineTo(23, 43);
    ctx.lineTo(-42, 25);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0004';
    ctx.beginPath();
    ctx.moveTo(20, -12);
    ctx.lineTo(44, -25);
    ctx.lineTo(23, 43);
    ctx.lineTo(14, 32);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff4';
    ctx.beginPath();
    ctx.moveTo(-44, -27);
    ctx.lineTo(0, -44);
    ctx.lineTo(44, -25);
    ctx.lineTo(20, -12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 32px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(widget.result), -12, 9, 48);
    ctx.restore();
    return;
  }
  if (widget.kind === 'wheel') {
    const elapsed = Date.now() - widget.rolledAt,
      step = (Math.PI * 2) / widget.choices.length,
      r = Math.min(w, h) / 2 - 12;
    if (r <= 0) return;
    const stop = widget.result < 0 ? 0 : -(widget.result + 0.5) * step - Math.PI / 2;
    const turn =
      elapsed >= 0 && elapsed < 900 ? stop - Math.PI * 8 * Math.pow(1 - elapsed / 900, 3) : stop;
    for (const [i, choice] of widget.choices.entries()) {
      const a = i * step + turn;
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, r, a, a + step);
      ctx.closePath();
      ctx.fillStyle = wheelColors[i % wheelColors.length];
      ctx.fill();
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(a + step / 2);
      line(ctx, choice, r * 0.3, -7, r * 0.65, 12, '#191812', true);
      ctx.restore();
    }
    ctx.fillStyle = '#302e2b';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 9, 1);
    ctx.lineTo(w / 2 + 9, 1);
    ctx.lineTo(w / 2, 23);
    ctx.fill();
    return;
  }
  ctx.save();
  const elapsed = widget.kind === 'flip' ? Date.now() - (widget.flippedAt ?? 0) : Infinity;
  if (elapsed >= 0 && elapsed < 320 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    ctx.translate(w / 2, 0);
    ctx.scale(0.05 + 0.95 * Math.abs(Math.cos((Math.PI * elapsed) / 320)), 1);
    ctx.translate(-w / 2, 0);
  }
  rounded(ctx, w, h, widget.kind === 'code' ? '#272822' : fill);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  const title = 'title' in widget ? widget.title : '';
  line(ctx, title, 12, 12, w - 24, 15, widget.kind === 'code' ? '#f7f5f2' : '#302e2b', true);
  switch (widget.kind) {
    case 'document':
      rowText(ctx, widget.body, 12, 39, w - 24, 14, Math.floor((h - 39) / 21));
      break;
    case 'mind':
      break;
    case 'task':
      line(ctx, widget.status, 12, 39, w - 24, 13, '#626d4f', true);
      line(ctx, widget.assignee || 'Без исполнителя', 12, 62, w - 24);
      line(ctx, widget.due || 'Без срока', 12, 83, w - 24, 13, '#706a65');
      rowText(ctx, widget.body, 12, 106, w - 24, 13, 2);
      break;
    case 'kanban': {
      const width = w / widget.columns.length;
      widget.columns.forEach((column, i) => {
        ctx.fillStyle = i % 2 ? '#f2eee9' : '#f7f5f2';
        ctx.fillRect(i * width + 2, 37, width - 4, h - 39);
        line(ctx, column, i * width + 10, 45, width - 18, 13, '#606950', true);
      });
      break;
    }
    case 'timeline': {
      const { dated, start, end, x } = timelineScale(widget.events, w);
      ctx.fillStyle = '#c9d2c0';
      ctx.fillRect(12, 56, w - 24, 2);
      if (dated.length) {
        line(ctx, new Date(start).toISOString().slice(0, 10), 12, 38, 92, 11);
        line(ctx, new Date(end).toISOString().slice(0, 10), w - 100, 38, 88, 11);
      }
      dated.forEach((event, i) => {
        const left = x(event.start),
          y = 68 + i * 24;
        ctx.fillStyle = wheelColors[i % wheelColors.length];
        if (event.type === 'milestone') {
          ctx.beginPath();
          ctx.moveTo(left, y + 9);
          ctx.lineTo(left + 7, y + 2);
          ctx.lineTo(left + 14, y + 9);
          ctx.lineTo(left + 7, y + 16);
          ctx.closePath();
          ctx.fill();
        } else ctx.fillRect(left, y, Math.max(7, x(event.end) - left || 0), 18);
        line(ctx, event.title, left + 17, y + 2, w - left - 17, 12, '#302e2b', true);
      });
      break;
    }
    case 'table': {
      const columns = Math.max(...widget.cells.map((row) => row.length)),
        cw = (w - 8) / columns;
      widget.cells.forEach((row, i) =>
        row.forEach((value, j) => {
          const x = 4 + j * cw,
            y = 37 + i * 25;
          ctx.strokeStyle = '#ded7d0';
          ctx.strokeRect(x, y, cw, 25);
          line(ctx, value, x + 5, y + 5, cw - 10, 13);
        })
      );
      break;
    }
    case 'code': {
      ctx.font = '13px monospace';
      ctx.textBaseline = 'top';
      widget.body
        .split('\n')
        .slice(0, Math.floor((h - 44) / 19))
        .forEach((value, i) => {
          let x = 12;
          value
            .split(
              /(\b(?:const|let|async|await|function|return|class|def|from|import|if|else|SELECT|FROM|WHERE|true|false|null)\b|"[^"]*"|'[^']*'|\b\d+\b)/g
            )
            .forEach((token, j) => {
              ctx.fillStyle =
                j % 2 === 0 || widget.language === 'text'
                  ? '#e1e3d6'
                  : /^['"]/.test(token)
                    ? '#bcd1a5'
                    : '#e9bdbb';
              ctx.fillText(token, x, 39 + i * 19);
              x += ctx.measureText(token).width;
            });
        });
      break;
    }
    case 'embed':
      line(ctx, widget.url || 'Укажите HTTPS-адрес', 12, 42, w - 24, 13);
      break;
    case 'flip':
      rowText(
        ctx,
        widget.flipped !== (elapsed >= 0 && elapsed < 160) ? widget.back : widget.front,
        12,
        43,
        w - 24
      );
      break;
    case 'file':
      line(ctx, widget.mime || 'Файл', 12, 40, w - 24, 12, '#706a65');
      break;
  }
  ctx.restore();
  ctx.restore();
}
