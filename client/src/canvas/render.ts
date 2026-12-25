import { paintRichText, richLayout } from '../workspace/richText';
import { paintConnector, paintMindEdges, paintWidget } from '../boardTools/paint';
import { shown, connectorPoints } from '../boardTools/model';
import type { BoardElement as El } from '../types';
import { bounds, localPoint, paths, type PaintPath } from '../drawing';
import type { Point } from '../utils/drawing';
import type { View, Rect } from '../workspace/settings';
import { textLines, lineHeight } from '../workspace/text';
import { overlaps } from './edit';
import type { FlipView } from '../boardTools/flipModel';

const geometry = new WeakMap<PaintPath, Path2D>();
function path(p: PaintPath) {
  let d = geometry.get(p);
  if (!d) {
    d = new Path2D(p.d);
    geometry.set(p, d);
  }
  return d;
}
const images = new Map<string, HTMLImageElement>();
function paint(c: CanvasRenderingContext2D, e: El, refresh: () => void, flip?: FlipView) {
  c.save();
  c.translate(e.x, e.y);
  c.rotate(((e.rotation ?? 0) * Math.PI) / 180);
  c.globalAlpha = e.opacity ?? 1;
  if (e.type === 'image' && e.imageUrl) {
    let img = images.get(e.imageUrl);
    if (!img) {
      img = new Image();
      img.onload = refresh;
      img.src = e.imageUrl;
      images.set(e.imageUrl, img);
    }
    if (img.complete && img.naturalWidth) c.drawImage(img, 0, 0, e.width!, e.height!);
  } else if (e.widget) {
    paintWidget(c, e, flip);
  } else if (e.type === 'text' || e.type === 'sticky') {
    if (e.type === 'sticky') {
      c.fillStyle = e.fill || '#fff3bd';
      c.fillRect(0, 0, e.width ?? 160, e.height ?? 100);
    }
    c.fillStyle = e.color;
    c.font = (e.fontSize || 16) + 'px ' + (e.fontFamily || 'Arial');
    c.textBaseline = 'top';
    if (e.richText) paintRichText(c, e);
    else textLines(e).forEach((line, i) => c.fillText(line, 0, i * lineHeight(e)));
  } else {
    c.lineJoin = 'round';
    for (const p of paths(e)) {
      c.globalAlpha = (e.opacity ?? 1) * (p.opacity ?? 1);
      const d = path(p);
      if (p.fill) {
        c.fillStyle = p.fill;
        c.fill(d, e.type === 'region' ? 'evenodd' : 'nonzero');
      }
      if (p.stroke && p.strokeWidth !== 0) {
        c.lineWidth = p.strokeWidth ?? e.strokeWidth;
        c.lineCap = p.lineCap ?? 'round';
        c.strokeStyle = p.stroke;
        c.setLineDash(p.dash ?? []);
        c.stroke(d);
      }
    }
  }
  if (e.masks?.length) {
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = 1;
    c.setLineDash([]);
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = '#000';
    for (const { points: p, radius: r } of e.masks) {
      c.beginPath();
      c.lineWidth = 2 * r;
      c.moveTo(p[0], p[1]);
      c.lineTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.stroke();
    }
  }
  c.restore();
}
export function disposeImages() {
  images.clear();
  scratch = undefined;
}
let scratch: HTMLCanvasElement | undefined;
export function drawObjects(
  c: CanvasRenderingContext2D,
  items: El[],
  v: View,
  w: number,
  h: number,
  refresh: () => void,
  flips?: Map<string, FlipView>,
) {
  const windowBox = {
    x: -v.x / v.scale,
    y: -v.y / v.scale,
    width: w / v.scale,
    height: h / v.scale,
  };
  c.save();
  c.translate(v.x, v.y);
  c.scale(v.scale, v.scale);
  const map = new Map(items.map((item) => [item.id, item]));
  const frames = items.filter((item) => item.widget?.kind === 'frame');
  for (const frame of frames) if (overlaps(bounds(frame), windowBox)) paint(c, frame, refresh);
  paintMindEdges(c, items, map);
  for (const el of items) {
    if (el.widget?.kind === 'frame') continue;
    if (el.widget?.kind === 'connector') {
      paintConnector(c, el, map);
      continue;
    }
    const box = bounds(el);
    if (!overlaps(box, windowBox)) continue;
    if (!el.masks?.length) {
      paint(c, el, refresh, flips?.get(el.id));
      continue;
    }
    // Composite only the visible portion of a masked object in isolation.
    const x = Math.max(box.x, windowBox.x),
      y = Math.max(box.y, windowBox.y);
    const scale = v.scale * Math.min(2, window.devicePixelRatio || 1);
    const width = Math.ceil(
      (Math.min(box.x + box.width, windowBox.x + windowBox.width) - x) * scale
    );
    const height = Math.ceil(
      (Math.min(box.y + box.height, windowBox.y + windowBox.height) - y) * scale
    );
    if (width < 1 || height < 1) continue;
    scratch ??= document.createElement('canvas');
    if (scratch.width < width) scratch.width = width;
    if (scratch.height < height) scratch.height = height;
    const tmp = scratch.getContext('2d')!;
    tmp.resetTransform();
    tmp.clearRect(0, 0, width, height);
    tmp.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    paint(tmp, el, refresh, flips?.get(el.id));
    c.drawImage(scratch, 0, 0, width, height, x, y, width / scale, height / scale);
  }
  c.restore();
}
let tester: CanvasRenderingContext2D;
export function pick(items: El[], p: Point, margin: number, fillOnly = false) {
  tester ??= document.createElement('canvas').getContext('2d')!;
  const map = new Map(items.map((e) => [e.id, e]));
  let frame: El | undefined;
  for (let i = items.length - 1; i >= 0; i--) {
    const el = items[i];
    if (!fillOnly && el.widget?.kind === 'connector') {
      const [a, b] = connectorPoints(el, map),
        dx = b.x - a.x,
        dy = b.y - a.y;
      const t = Math.max(
        0,
        Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))
      );
      if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= margin + el.strokeWidth / 2)
        return el;
      continue;
    }
    if (
      !fillOnly &&
      el.widget?.kind === 'frame' &&
      p.x >= el.x - margin &&
      p.x <= el.x + (el.width ?? 0) + margin &&
      p.y >= el.y - 29 - margin &&
      p.y <= el.y + (el.height ?? 0) + margin
    ) {
      frame ??= el;
      continue;
    }

    if (
      !overlaps(bounds(el), {
        x: p.x - margin,
        y: p.y - margin,
        width: 2 * margin,
        height: 2 * margin,
      })
    )
      continue;
    const { x, y } = localPoint(el, p);
    if (
      el.masks?.some((m) => {
        const d = new Path2D();
        d.moveTo(m.points[0], m.points[1]);
        for (let i = 0; i < m.points.length; i += 2) d.lineTo(m.points[i], m.points[i + 1]);
        tester.lineCap = tester.lineJoin = 'round';
        tester.lineWidth = m.radius * 2;
        return tester.isPointInStroke(d, x, y);
      })
    )
      continue;
    if (el.widget) {
      if (!fillOnly) return el;
      continue;
    }
    if (['image', 'text', 'sticky'].includes(el.type)) {
      if (
        !fillOnly &&
        x >= -margin &&
        y >= -margin &&
        x <= (el.width ?? bounds(el).width) + margin &&
        y <=
          (el.type === 'image'
            ? (el.height ?? 0)
            : Math.max(
                el.height ?? 0,
                el.richText ? richLayout(el).height : lineHeight(el) * textLines(el).length,
              )) +
            margin
      )
        return el;
      continue;
    }
    for (const part of paths(el)) {
      const d = path(part);
      if (
        !['pen', 'line', 'polyline'].includes(el.type) &&
        /z\s*$/i.test(part.d) &&
        tester.isPointInPath(d, x, y, el.type === 'region' ? 'evenodd' : 'nonzero')
      )
        return el;
      if (fillOnly) continue;
      if (part.fill && tester.isPointInPath(d, x, y, el.type === 'region' ? 'evenodd' : 'nonzero'))
        return el;
      tester.lineWidth = (part.strokeWidth ?? el.strokeWidth) + margin * 2;
      if (tester.isPointInStroke(d, x, y)) return el;
    }
  }
  return frame;
}
export function order(elements: Map<string, El>) {
  return shown(elements).sort((a, b) => (b.zIndex ?? 5) - (a.zIndex ?? 5));
}
export const world = (p: Point, v: View) => ({
  x: (p.x - v.x) / v.scale,
  y: (p.y - v.y) / v.scale,
});
export const screen = (p: Point, v: View) => ({ x: p.x * v.scale + v.x, y: p.y * v.scale + v.y });
export function zoomAt(view: View, p: Point, scale: number, anchor = world(p, view)) {
  scale = Math.max(0.001, Math.min(10, scale));
  return { x: p.x - anchor.x * scale, y: p.y - anchor.y * scale, scale };
}
export function fit(box: Rect) {
  const p = { x: innerWidth / 2, y: innerHeight / 2 };
  return zoomAt(
    { x: 0, y: 0, scale: 1 },
    p,
    Math.min(
      (innerWidth - 110) / Math.max(1, box.width),
      (innerHeight - 160) / Math.max(1, box.height),
      5
    ),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  );
}
