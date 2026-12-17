import { pageRect, type View, type PersonalSettings, type WorkspaceSettings } from './settings';
export { pageRect };
type Surface = WorkspaceSettings['texture'];
export const textures: Record<Surface, [string, string]> = {
  plain: ['Свой цвет', '#fcfbf8'],
  white: ['Белая бумага', '#ffffff'],
  old: ['Старая бумага', '#eee0be'],
  cool: ['Холодная бумага', '#e7eef5'],
  warm: ['Тёплая бумага', '#faf2e2'],
  canvas: ['Холст', '#efe9db'],
  green: ['Зелёная доска', '#264b41'],
  black: ['Чёрная доска', '#282b2a'],
  blue: ['Синяя доска', '#243e56'],
  cork: ['Пробка', '#c4a682'],
  stone: ['Светлый камень', '#dad7d1'],
  darkStone: ['Тёмный камень', '#4b4d4d'],
  slate: ['Сланец', '#343840'],
  kraft: ['Крафтовая бумага', '#d2b58d'],
  marble: ['Мрамор', '#f4f3ef'],
};
export const grids = {
  none: 'Без сетки',
  adaptive: 'Адаптивная',
  graph: 'Миллиметровка',
  dots: 'Точки',
  squares: 'Квадраты',
  lines: 'Линейка',
  isometric: 'Изометрия',
  hex: 'Шестиугольники',
  axes: 'Координаты',
} satisfies Record<WorkspaceSettings['grid'], string>;

// Periodic value noise. Each octave wraps independently so no edge appears on repeated tiles.
const tiles = new Map<Surface, HTMLCanvasElement>();
function tile(kind: Surface) {
  const cached = tiles.get(kind);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  const n = 192;
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(n, n);
  let seed = 1087;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5;
  const values = Float32Array.from({ length: n * n }, random);
  function noise(x: number, y: number, period: number) {
    const u = x / period,
      v = y / period,
      i = Math.floor(u),
      j = Math.floor(v),
      count = n / period;
    const at = (a: number, b: number) => values[(a % count) + (b % count) * n];
    return (
      (at(i, j) * (1 - u + i) + at(i + 1, j) * (u - i)) * (1 - v + j) +
      (at(i, j + 1) * (1 - u + i) + at(i + 1, j + 1) * (u - i)) * (v - j)
    );
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const grain = random(),
        cloud = noise(x, y, 48) + noise(x, y, 16) * 0.5,
        fine = noise(x, y, 4);
      let alpha = grain * 22 + fine * 5;
      switch (kind) {
        case 'old':
          alpha += cloud * 28 + (grain < -0.48 ? -28 : 0);
          break;
        case 'kraft':
          alpha += noise(x, y * 4, 12) * 18 + fine * 17;
          break;
        case 'canvas':
          alpha += 18 * Math.sin((x * Math.PI) / 2) + 16 * Math.cos((y * Math.PI) / 2);
          break;
        case 'cork':
          alpha = 102 * fine + 48 * grain + 30 * cloud;
          break;
        case 'slate':
          alpha = grain * 21 + 24 * noise(x, y * 4, 16);
          break;
        case 'darkStone':
        case 'stone':
          alpha = 50 * fine + 52 * grain + cloud * 28;
          break;
        case 'marble': {
          const vein = Math.sin(((x + y) * 2 * Math.PI) / n + 4 * cloud + fine / 3);
          alpha = grain * 6 - 44 * Math.exp(-vein * vein * 60) + 12 * cloud;
          break;
        }
        case 'green':
        case 'black':
        case 'blue':
          alpha += cloud * 32 + fine * 16;
          break;
      }
      const offset = (y * n + x) * 4;
      pixels.data.fill(alpha > 0 ? 255 : 0, offset, offset + 3);
      pixels.data[offset + 3] = Math.abs(alpha);
    }
  ctx.putImageData(pixels, 0, 0);
  tiles.set(kind, canvas);
  return canvas;
}

export function gridStep(settings: WorkspaceSettings, scale: number) {
  const cell = settings.cell;
  if (!settings.adaptive || scale <= 0 || !Number.isFinite(scale)) return cell;
  const px = cell * scale;
  return (
    cell *
    2 ** (px < 14 ? Math.ceil(Math.log2(14 / px)) : px > 64 ? Math.floor(Math.log2(64 / px)) : 0)
  );
}

function grid(
  ctx: CanvasRenderingContext2D,
  view: View,
  w: number,
  h: number,
  s: WorkspaceSettings
) {
  const { scale, x, y } = view;
  const step = gridStep(s, scale) * scale;
  if (step <= 0 || s.grid === 'none') return;
  const line = Math.max(0.45, Math.min(20, s.gridWidth * scale));
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = s.gridColor;
  ctx.lineWidth = line;
  ctx.globalAlpha = s.gridOpacity;
  const mod = (val: number, base: number) => val - Math.floor(val / base) * base;
  if (s.grid === 'hex' || s.grid === 'dots') {
    // Limit both tile memory and pattern density at extreme zoom levels.
    if (step > 2) {
      const hex = s.grid === 'hex';
      const cell = Math.min(256, Math.max(16, Math.ceil(step)));
      const swatch = document.createElement('canvas');
      swatch.width = hex ? cell * 3 : cell;
      swatch.height = hex ? Math.round(cell * Math.sqrt(3)) : cell;
      const paint = swatch.getContext('2d')!;
      const t = swatch.height / 2;
      paint.strokeStyle = paint.fillStyle = s.gridColor;
      paint.lineWidth = (line * cell) / step;
      paint.lineJoin = 'round';
      if (hex) {
        for (const offset of [-1, 0, 1]) {
          const a = swatch.width * offset;
          for (const b of [-2 * t, 0, 2 * t]) {
            paint.moveTo(a, b + t);
            paint.lineTo(a + cell, b + t);
            paint.lineTo(a + 1.5 * cell, b);
            paint.lineTo(a + 2.5 * cell, b);
            paint.lineTo(a + 3 * cell, b + t);
            paint.moveTo(a + cell, b + t);
            paint.lineTo(a + 1.5 * cell, b + 2 * t);
            paint.moveTo(a + 2.5 * cell, b);
            paint.lineTo(a + 3 * cell, b - t);
          }
        }
        paint.stroke();
      } else {
        paint.arc(
          cell / 2,
          cell / 2,
          Math.min(cell / 3, (Math.max(0.8, line) * cell) / step),
          0,
          Math.PI * 2
        );
        paint.fill();
      }
      const pattern = ctx.createPattern(swatch, 'repeat')!;
      const origin = hex ? 0 : step / 2;
      pattern.setTransform(
        new DOMMatrix()
          .translate(x - origin, y - origin)
          .scale(step / cell, ((hex ? Math.sqrt(3) : 1) * step) / swatch.height)
      );
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    }
  } else {
    const stroke = (space: number, alpha: number, width: number) => {
      if (space < 3) return;
      ctx.lineWidth = Math.min(space * 0.4, width);
      ctx.globalAlpha = Math.min(1, s.gridOpacity * alpha);
      ctx.beginPath();
      if (s.grid !== 'lines') {
        for (let a = mod(x, space); a <= w; a += space) {
          ctx.moveTo(a, 0);
          ctx.lineTo(a, h);
        }
      }
      if (s.grid === 'isometric') {
        for (const slope of [1 / Math.sqrt(3), -1 / Math.sqrt(3)]) {
          const stride = (space * 2) / Math.sqrt(3);
          for (
            let a = mod(y - x * slope, stride) - Math.ceil(w / stride) * stride;
            a <= h + w;
            a += stride
          ) {
            ctx.moveTo(0, a);
            ctx.lineTo(w, a + slope * w);
          }
        }
      } else
        for (let b = mod(y, space); b <= h; b += space) {
          ctx.moveTo(0, b);
          ctx.lineTo(w, b);
        }
      ctx.stroke();
    };
    if (s.subdivisions > 1) stroke(step / s.subdivisions, 0.5, line * 0.6);
    stroke(step, 1, line);
    stroke(step * s.major, 1.45, line * 1.25);
    if (s.grid === 'axes') {
      ctx.lineWidth = Math.max(1.5, line * 1.6);
      ctx.globalAlpha = Math.min(1, s.gridOpacity * 2.5);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.font = '11px sans-serif';
      if (step * s.major > 30) {
        const d = step * s.major;
        for (let a = mod(x, d); a < w; a += d)
          ctx.fillText(String(Math.round((a - x) / scale)), a + 4, y + 14);
        for (let b = mod(y, d); b < h; b += d)
          if (Math.abs(b - y) > 1) ctx.fillText(String(Math.round((y - b) / scale)), x + 5, b - 4);
      }
    }
  }
  ctx.restore();
}

export interface BackgroundFlags {
  theme?: PersonalSettings['theme'];
  background?: boolean;
  grid?: boolean;
  export?: boolean;
}
export function drawBackground(
  ctx: CanvasRenderingContext2D,
  view: View,
  width: number,
  height: number,
  settings: WorkspaceSettings,
  flags: BackgroundFlags = {}
) {
  const { theme = 'custom', background = true, grid: useGrid = true } = flags;
  const dark =
    theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const surface = theme === 'custom' ? settings.texture : dark ? 'slate' : 'white';
  const color = theme === 'custom' ? settings.background : textures[surface][1];
  ctx.save();
  if (settings.mode === 'document') {
    if (!flags.export && background) {
      ctx.fillStyle = dark ? '#232427' : '#dedbd6';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.beginPath();
    for (let i = 0; i < settings.pages; i++) {
      const r = pageRect(settings, i),
        y = r.y * view.scale + view.y;
      if (y + r.height * view.scale >= 0 && y <= height)
        ctx.rect(view.x, y, r.width * view.scale, r.height * view.scale);
    }
    ctx.clip();
  }
  if (background) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    if (!['white', 'plain'].includes(surface) && settings.intensity && view.scale > 0.04) {
      const pattern = ctx.createPattern(tile(surface), 'repeat')!;
      pattern.setTransform(new DOMMatrix().translate(view.x, view.y).scale(view.scale));
      ctx.save();
      ctx.globalAlpha = settings.intensity;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
  if (useGrid)
    grid(ctx, view, width, height, dark ? { ...settings, gridColor: '#c4c7ca' } : settings);
  ctx.restore();
}
