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
