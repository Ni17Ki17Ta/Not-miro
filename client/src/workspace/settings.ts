import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const fraction = z.number().min(0).max(1);
export const settingsSchema = z
  .object({
    mode: z.enum(['infinite', 'document']),
    paper: z.enum(['A4', 'A3', 'A5']),
    landscape: z.boolean(),
    pages: z.number().int().min(1).max(100),
    grid: z.enum([
      'none',
      'adaptive',
      'graph',
      'dots',
      'squares',
      'lines',
      'isometric',
      'hex',
      'axes',
    ]),
    cell: z.number().min(4).max(256),
    gridColor: color,
    gridWidth: z.number().min(0.1).max(5),
    gridOpacity: fraction,
    major: z.number().int().min(2).max(20),
    subdivisions: z.number().int().min(1).max(10),
    adaptive: z.boolean(),
    snapGrid: z.boolean(),
    texture: z.enum([
      'plain',
      'white',
      'old',
      'cool',
      'warm',
      'canvas',
      'green',
      'black',
      'blue',
      'cork',
      'stone',
      'darkStone',
      'slate',
      'kraft',
      'marble',
    ]),
    background: color,
    intensity: fraction,
  })
  .strict();

export type WorkspaceSettings = z.infer<typeof settingsSchema>;
export const defaultSettings: WorkspaceSettings = {
  mode: 'infinite',
  paper: 'A4',
  landscape: false,
  pages: 1,
  grid: 'dots',
  cell: 24,
  gridColor: '#92897e',
  gridWidth: 1,
  gridOpacity: 0.38,
  major: 5,
  subdivisions: 1,
  adaptive: true,
  snapGrid: false,
  texture: 'plain',
  background: '#fcfbf8',
  intensity: 0.48,
};

export const personalSchema = z.object({
  theme: z.enum(['light', 'dark', 'system', 'custom']),
  cursors: z.boolean(),
  names: z.boolean(),
  snapObjects: z.boolean(),
  guides: z.boolean(),
  minimap: z.boolean(),
  hideToolbar: z.boolean(),
  zoomSensitivity: z.number().min(0.25).max(3),
  smoothing: fraction,
});
export type PersonalSettings = z.infer<typeof personalSchema>;
export const defaultPersonal: PersonalSettings = {
  theme: 'custom',
  cursors: true,
  names: true,
  snapObjects: true,
  guides: true,
  minimap: false,
  hideToolbar: false,
  zoomSensitivity: 1,
  smoothing: 0.55,
};

export const papers = { A3: [297, 420], A4: [210, 297], A5: [148, 210] } as const;
export type Rect = { x: number; y: number; width: number; height: number };
export type View = { x: number; y: number; scale: number };

export function pageRect({ paper, landscape }: WorkspaceSettings, index: number): Rect {
  const size = papers[paper];
  const width = Math.round((size[landscape ? 1 : 0] * 96) / 25.4);
  const height = Math.round((size[landscape ? 0 : 1] * 96) / 25.4);
  return { x: 0, y: index * (height + 48), width, height };
}
