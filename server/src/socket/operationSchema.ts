import { richTextSchema } from './richText.js';
import { flipSide, widgetSchema } from './widgetSchema.js';
import { z } from 'zod';
const coordinate = z.number().finite().min(-10_000_000).max(10_000_000);
const unit = z.number().finite().min(0).max(1);
const shapeIds = new Set([
  'square',
  'rect',
  'rounded',
  'circle',
  'ellipse',
  'equilateral',
  'rightTriangle',
  'triangle',
  'diamond',
  'trapezoid',
  'parallelogram',
  'semicircle',
  'quarter',
  'pentagon',
  'hexagon',
  'heptagon',
  'octagon',
  'nonagon',
  'decagon',
  'polygon',
  'star',
  'right',
  'left',
  'up',
  'down',
  'both',
  'bent',
  'corner',
  'cross',
  'plus',
  'minus',
  'braces',
  'speech',
  'cloud',
  'lightning',
  'heart',
  'start',
  'process',
  'decision',
  'io',
  'document',
  'documents',
  'database',
  'subprocess',
  'preparation',
  'connector',
  'manual',
  'delay',
  'storage',
  'cube',
  'cuboid',
  'cylinder',
  'cone',
  'frustum',
  'sphere',
  'pyramid',
  'truncated',
  'prism',
  'hexPrism',
  'tetrahedron',
  'octahedron',
  'line',
  'polyline',
  'curve',
  'lineArrow',
  'curveArrow',
  'arc',
  'wavy',
  'sine',
  'parabola',
  'sCurve',
]);
export const elementSchema = z
  .object({
    shape: z
      .string()
      .refine((id) => shapeIds.has(id))
      .optional(),
    rotation: coordinate.optional(),
    groupId: z.string().max(128).optional(),
    locked: z.boolean().optional(),
    brush: z.enum(['pen', 'pencil', 'felt', 'marker', 'brush', 'calligraphy']).optional(),
    opacity: unit.optional(),
    fillOpacity: unit.optional(),
    pressureSensitivity: unit.optional(),
    smoothing: unit.optional(),
    pressures: z.array(unit).max(50000).optional(),
    lineCap: z.enum(['round', 'square', 'butt']).optional(),
    sides: z.number().int().min(3).max(100).optional(),
    hiddenEdges: z.boolean().optional(),
    startAngle: coordinate.optional(),
    sweepAngle: z.number().finite().min(-360).max(360).optional(),
    showRadii: z.boolean().optional(),
    showCenter: z.boolean().optional(),
    sector: z.boolean().optional(),
    masks: z
      .array(
        z.object({
          points: z
            .array(coordinate)
            .min(2)
            .max(100000)
            .refine((a) => a.length % 2 === 0),
          radius: z.number().positive().max(100000),
        }),
      )
      .max(2048)
      .optional(),
    regionPath: z
      .string()
      .min(3)
      .max(1200000)
      .regex(/^[MLHVZmlhvz0-9., +eE-]+$/)
      .optional(),
    widget: widgetSchema.optional(),
    frameId: z.string().max(128).optional(),
    id: z.string().min(1).max(128),
    type: z.enum([
      'pen',
      'rect',
      'ellipse',
      'line',
      'arrow',
      'text',
      'sticky',
      'image',
      'triangle',
      'diamond',
      'star',
      'polyline',
      'shape',
      'compass',
      'widget',
      'region',
    ]),
    x: coordinate,
    y: coordinate,
    width: coordinate.optional(),
    height: coordinate.optional(),
    radius: coordinate.optional(),
    points: z
      .array(coordinate)
      .max(100_000)
      .refine((p) => p.length % 2 === 0)
      .optional(),
    text: z.string().max(20_000).optional(),
    richText: richTextSchema.optional(),
    fontSize: z.number().finite().min(1).max(10_000).optional(),
    fontFamily: z.string().max(200).optional(),
    color: z.string().max(128),
    fill: z.string().max(128).optional(),
    strokeWidth: z.number().finite().min(0).max(1000),
    lineStyle: z.enum(['solid', 'dashed', 'dotted', 'wavy']).optional(),
    imageUrl: z
      .string()
      .max(2 * 1024 * 1024)
      .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,/)
      .optional(),
    zIndex: z.number().finite().min(1).max(10).optional(),
    createdBy: z.string().max(128),
    version: z.number().finite(),
    updatedAt: z.number().finite(),
  })
  .refine((e) => {
    const widget = e.widget;
    if (
      widget?.kind === 'flip' &&
      (widget.frontRich?.runs?.some((run) => run.end > widget.front.length) ||
        widget.backRich?.runs?.some((run) => run.end > widget.back.length))
    )
      return false;
    if (
      e.richText &&
      (!['text', 'sticky'].includes(e.type) ||
        e.richText.runs?.some((run) => run.end > (e.text?.length ?? 0)))
    )
      return false;
    if (e.type === 'widget')
      return (
        !!e.widget &&
        !!e.width &&
        e.width > 0 &&
        !!e.height &&
        e.height > 0 &&
        (e.widget.kind !== 'connector' || e.points?.length === 4) &&
        (e.widget.kind !== 'dice' || e.widget.result <= e.widget.sides) &&
        (e.widget.kind !== 'wheel' || e.widget.result < e.widget.choices.length)
      );
    if (e.widget) return false;
    if (e.type === 'compass')
      return !!e.radius && e.radius > 0 && e.startAngle !== undefined && !!e.sweepAngle;
    if (e.type === 'shape') return !!e.shape && e.width !== undefined && e.height !== undefined;
    if (e.type === 'region') return !!e.regionPath && !!e.width && !!e.height;
    if (e.type === 'image') return !!e.imageUrl && !!e.width && !!e.height;
    if (['pen', 'line', 'polyline', 'arrow'].includes(e.type)) return (e.points?.length ?? 0) >= 4;
    return true;
  });
const element = elementSchema;
export const operationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add'), element }),
  z.object({ type: z.literal('update'), element, flipSide: flipSide.optional() }),
  z.object({
    type: z.literal('remove'),
    elementId: z.string().min(1).max(128),
    createdBy: z.string().max(128),
  }),
  z.object({ type: z.literal('clear'), byUserId: z.string().max(128) }),
]);
