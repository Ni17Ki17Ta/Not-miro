import type { BoardStore } from './board';
import type { Brush, Tool } from '../types';

export interface ToolOptions {
  brush: Brush;
  shape: string;
  sides: number;
  hiddenEdges: boolean;
  opacity: number;
  fillOpacity: number;
  smoothing: number;
  pressureSensitivity: number;
  lineCap: 'round' | 'square' | 'butt';
  eraserMode: 'object' | 'partial';
  tolerance: number;
}
export const initialOptions: ToolOptions = {
  brush: 'pen',
  shape: 'rect',
  sides: 5,
  hiddenEdges: true,
  opacity: 1,
  fillOpacity: 1,
  smoothing: 0.65,
  pressureSensitivity: 0.7,
  lineCap: 'round',
  eraserMode: 'object',
  tolerance: 2,
};
const widths: Record<string, number> = {
  pen: 2,
  pencil: 3,
  felt: 10,
  marker: 24,
  brush: 12,
  calligraphy: 8,
  eraser: 24,
};
type Preset = Pick<ToolOptions, 'opacity' | 'pressureSensitivity' | 'smoothing' | 'lineCap'> & {
  color: string;
  strokeWidth: number;
};
const presets = new Map<string, Preset>();
const key = (tool: Tool, o: ToolOptions) =>
  tool === 'pen' ? o.brush : tool === 'shape' ? 'shape/' + o.shape : tool;

export function switchPreset(s: BoardStore, tool: Tool, patch: Partial<ToolOptions>) {
  const options = { ...s.options, ...patch };
  const prev = key(s.tool, s.options),
    next = key(tool, options);
  if (prev === next) return { options };
  const { opacity, pressureSensitivity, smoothing, lineCap } = s.options;
  presets.set(prev, {
    opacity,
    pressureSensitivity,
    smoothing,
    lineCap,
    color: s.color,
    strokeWidth: s.strokeWidth,
  });
  const preset = presets.get(next);
  const marker = next === 'marker';
  return {
    options: {
      ...options,
      opacity: preset?.opacity ?? (marker ? 0.34 : 1),
      smoothing: preset?.smoothing ?? 0.65,
      pressureSensitivity: preset?.pressureSensitivity ?? 0.7,
      lineCap: preset?.lineCap ?? (marker ? 'square' : 'round'),
    },
    color: preset?.color ?? (marker ? '#f9ca24' : next === 'bucket' ? '#a1b29a' : '#302e2b'),
    strokeWidth: preset?.strokeWidth ?? widths[next] ?? 2,
  };
}
