export function exportSizing(bounds: { x: number; y: number; width: number; height: number }) {
  const padding = 32;
  const width = Math.max(1, bounds.width) + padding * 2, height = Math.max(1, bounds.height) + padding * 2;
  if (![bounds.x, bounds.y, width, height].every(Number.isFinite)) throw new Error('Некорректные размеры доски');
  const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(20_000_000 / (width * height)));
  return { x: bounds.x - padding, y: bounds.y - padding, width, height, scale,
    pixelWidth: Math.max(1, Math.floor(width * scale)), pixelHeight: Math.max(1, Math.floor(height * scale)) };
}
