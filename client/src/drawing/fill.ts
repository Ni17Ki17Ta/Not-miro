import type { BoardElement } from '../types';
import type { Point } from '../utils/drawing';
import { bounds } from './bounds';
import { n } from './shapes';
import { paths } from './paint';

const pixels = 1024;
const maxVertices = 45_000;

// 4-connected flood prevents leaking through a single diagonal corner.
// A component touching the scratch canvas is never a valid paint bucket.
export function enclosedArea(
  walls: Uint8Array,
  width: number,
  height: number,
  sx: number,
  sy: number
) {
  const size = width * height,
    start = sy * width + sx;
  if (walls[start] || sx < 0 || sx >= width || sy < 0 || sy >= height) return null;
  const queue = new Int32Array(size),
    seen = new Uint8Array(size);
  let head = 0,
    tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  let left = sx,
    right = sx,
    top = sy,
    bottom = sy;
  const enqueue = (index: number) => {
    if (walls[index] || seen[index]) return;
    queue[tail++] = index;
    seen[index] = 1;
  };
  while (head < tail) {
    const index = queue[head++],
      x = index % width,
      y = (index - x) / width;
    if (!x || !y || x === width - 1 || y === height - 1) return null;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
    enqueue(index - 1);
    enqueue(index + 1);
    enqueue(index - width);
    enqueue(index + width);
  }
  return { seen, left, right, top, bottom };
}

// Trace all oriented pixel boundaries as compact closed loops. Inner
// boundaries have the opposite winding so nested holes survive SVG and PDF.
export function traceArea(
  area: NonNullable<ReturnType<typeof enclosedArea>>,
  width: number,
  scale: number
) {
  const { seen, left, right, top, bottom } = area;
  const stride = width + 1;
  const edges = new Uint8Array(stride * (bottom + 2));
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const i = y * width + x;
      if (!seen[i]) continue;
      const j = y * stride + x;
      if (!seen[i - width]) edges[j] |= 1;
      if (!seen[i + 1]) edges[j + 1] |= 2;
      if (!seen[i + width]) edges[j + stride + 1] |= 4;
      if (!seen[i - 1]) edges[j + stride] |= 8;
    }
  }
  const step = [1, stride, -1, -stride];
  const coord = (index: number) =>
    n(((index % stride) - left) / scale) + ' ' + n((Math.floor(index / stride) - top) / scale);
  let d = '',
    vertices = 0;
  for (let start = top * stride + left; start < edges.length; start++) {
    while (edges[start]) {
      let i = start,
        dir = 0;
      d += 'M' + coord(start);
      do {
        // At diagonal contacts turn right first, keeping paint on the right.
        const flags = edges[i];
        let next = (dir + 1) % 4;
        if (!(flags & (1 << next))) next = dir;
        if (!(flags & (1 << next))) next = (dir + 3) % 4;
        if (!(flags & (1 << next))) next = (dir + 2) % 4;
        if (!(flags & (1 << next))) return null;
        if (dir !== next && i !== start) {
          if (++vertices > maxVertices) return null;
          d += ' L' + coord(i);
        }
        edges[i] &= ~(1 << next);
        dir = next;
        i += step[dir];
      } while (i !== start);
      d += ' Z';
    }
  }
  return d.length <= 1_200_000 ? d : null;
}

function wallsCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  return canvas.getContext('2d', { willReadFrequently: true });
}

// Expand only as far as the gap compensation shrank the enclosed area.
// The original raster (including erased holes) stops the fill at real ink.
function restoreBorder(
  area: NonNullable<ReturnType<typeof enclosedArea>>,
  ink: Uint8ClampedArray,
  amount: number
) {
  const { seen } = area;
  const queue = new Int32Array(seen.length);
  let head = 0,
    tail = 0;
  for (let y = area.top; y <= area.bottom; y++) {
    for (let x = area.left; x <= area.right; x++) {
      const i = y * pixels + x;
      if (seen[i] && (!seen[i - 1] || !seen[i + 1] || !seen[i - pixels] || !seen[i + pixels]))
        queue[tail++] = i;
    }
  }
  const offsets = [-pixels, pixels, -1, 1, -pixels - 1, -pixels + 1, pixels - 1, pixels + 1];
  for (let layer = 0; layer < amount; layer++) {
    const end = tail;
    while (head < end) {
      const previous = queue[head++];
      for (const offset of offsets) {
        const index = previous + offset;
        if (seen[index] || ink[4 * index + 3] > 64) continue;
        const x = index % pixels,
          y = (index - x) / pixels;
        if (x <= 0 || x >= pixels - 1 || y <= 0 || y >= pixels - 1) continue;
        seen[index] = 1;
        queue[tail++] = index;
        area.left = Math.min(area.left, x);
        area.right = Math.max(area.right, x);
        area.top = Math.min(area.top, y);
        area.bottom = Math.max(area.bottom, y);
      }
    }
  }
}

function drawWall(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  tolerance: number,
  scale: number
) {
  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(((el.rotation || 0) * Math.PI) / 180);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const path of paths(el)) {
    const d = new Path2D(path.d);
    if (path.stroke) {
      // Treat decorative dashes as a continuous boundary.
      ctx.lineWidth = Math.max(1 / scale, (path.strokeWidth || 0) + tolerance);
      ctx.stroke(d);
    } else if (el.type === 'pen' && path.fill) {
      ctx.fill(d);
      if (tolerance) {
        ctx.lineWidth = tolerance;
        ctx.stroke(d);
      }
    }
  }
  if (el.masks?.length) {
    ctx.globalCompositeOperation = 'destination-out';
    for (const { points, radius } of el.masks) {
      ctx.lineWidth = radius * 2;
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      if (points.length === 2) ctx.lineTo(points[0] + 0.001, points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function fillRegion(elements: BoardElement[], point: Point, tolerance: number) {
  const context = wallsCanvas();
  if (!context) return null;
  let scratch: CanvasRenderingContext2D | null = null;
  const walls = new Uint8Array(pixels * pixels);
  const gap = Math.min(32, Math.max(0, tolerance || 0));
  const candidates = elements.filter(
    (el) => !['text', 'image', 'sticky', 'region'].includes(el.type) && el.opacity !== 0
  );
  // Retry at coarser scale only if the initial window cuts through a wall.
  for (const scale of [2, 0.5, 0.125, 0.03125]) {
    const half = pixels / (2 * scale);
    const x = point.x - half,
      y = point.y - half;
    context.resetTransform();
    context.clearRect(0, 0, pixels, pixels);
    context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    let touchesEdge = false;
    const renderWalls = (gapWidth: number) => {
      for (const el of candidates) {
        const box = bounds(el);
        if (
          box.x > x + half * 2 + gap ||
          box.y > y + half * 2 + gap ||
          box.x + box.width < x - gap ||
          box.y + box.height < y - gap
        )
          continue;
        if (
          box.x < x ||
          box.y < y ||
          box.x + box.width >= x + half * 2 ||
          box.y + box.height >= y + half * 2
        )
          touchesEdge = true;
        if (el.masks?.length) {
          scratch ??= wallsCanvas();
          if (!scratch) return null;
          scratch.resetTransform();
          scratch.clearRect(0, 0, pixels, pixels);
          scratch.setTransform(context.getTransform());
          drawWall(scratch, el, gapWidth, scale);
          context.save();
          context.resetTransform();
          context.drawImage(scratch.canvas, 0, 0);
          context.restore();
        } else drawWall(context, el, gapWidth, scale);
      }
    };
    renderWalls(gap);
    const alpha = context.getImageData(0, 0, pixels, pixels).data;
    for (let i = 0; i < walls.length; i++) walls[i] = +(alpha[i * 4 + 3] > 64);
    const area = enclosedArea(walls, pixels, pixels, pixels / 2, pixels / 2);
    if (!area) {
      if (!touchesEdge) return null;
      continue;
    }
    if (gap > 0) {
      context.save();
      context.resetTransform();
      context.clearRect(0, 0, pixels, pixels);
      context.restore();
      renderWalls(0);
      restoreBorder(
        area,
        context.getImageData(0, 0, pixels, pixels).data,
        Math.ceil((gap * scale) / 2)
      );
    }
    const regionPath = traceArea(area, pixels, scale);
    if (!regionPath) return null;
    return {
      x: x + area.left / scale,
      y: y + area.top / scale,
      width: (area.right - area.left + 1) / scale,
      height: (area.bottom - area.top + 1) / scale,
      regionPath,
    };
  }
  return null;
}
