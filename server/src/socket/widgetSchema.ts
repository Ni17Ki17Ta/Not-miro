import { z } from 'zod';
import { richTextSchema, webLink } from './richText.js';

const caption = z.string().max(200);
const text = z.string().max(20000);
const id = z.string().min(1).max(128);
const coord = z.number().finite().min(-10000000).max(10000000);
const date = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/);
export const flipSide = z.enum(['front', 'back']);
export type FlipSide = z.infer<typeof flipSide>;
export const httpsUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  });
export const frameFormats = ['free', '16:9', '4:3', '1:1', 'A4'] as const;
export const icons = [
  'sparkles',
  'star',
  'check',
  'heart',
  'flag',
  'lightbulb',
  'person',
  'book',
  'pin',
  'bolt',
  'target',
  'clock',
] as const;
export const widgetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('frame'),
    title: caption,
    format: z.enum(frameFormats),
    hidden: z.boolean(),
  }),
  z.object({
    kind: z.literal('connector'),
    start: id.optional(),
    end: id.optional(),
    direction: z.enum(['none', 'end', 'both', 'start']),
  }),
  z.object({ kind: z.literal('document'), title: caption, body: text }),
  z.object({
    kind: z.literal('mind'),
    title: caption,
    parent: id.optional(),
    branchColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
  }),
  z.object({
    kind: z.literal('task'),
    title: caption,
    body: text,
    status: caption,
    assignee: caption,
    due: date,
    kanban: id.optional(),
  }),
  z.object({
    kind: z.literal('kanban'),
    title: caption,
    columns: z
      .array(caption.min(1))
      .min(1)
      .max(8)
      .refine((values) => new Set(values).size === values.length),
  }),
  z.object({
    kind: z.literal('timeline'),
    title: caption,
    events: z
      .array(
        z.object({
          id,
          title: caption,
          start: date,
          end: date,
          type: z.enum(['event', 'milestone', 'task']),
        })
      )
      .max(80),
  }),
  z.object({
    kind: z.literal('table'),
    title: caption,
    cells: z
      .array(z.array(z.string().max(500)).min(1).max(20))
      .min(1)
      .max(30),
  }),
  z.object({
    kind: z.literal('code'),
    title: caption,
    language: z.enum(['text', 'javascript', 'typescript', 'python', 'html', 'css', 'json', 'sql']),
    body: text,
  }),
  z.object({ kind: z.literal('embed'), title: caption, url: z.union([httpsUrl, z.literal('')]) }),
  z.object({
    kind: z.literal('flip'),
    title: caption,
    front: text,
    back: text,
    frontRich: richTextSchema.optional(),
    backRich: richTextSchema.optional(),
    objectLink: webLink.optional(),
    flipped: z.boolean(),
    flippedAt: z.number().int().nonnegative().optional(),
    frontColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
    backColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
  }),
  z.object({
    kind: z.literal('dice'),
    sides: z.union([
      z.literal(4),
      z.literal(6),
      z.literal(8),
      z.literal(10),
      z.literal(12),
      z.literal(20),
      z.literal(100),
    ]),
    result: z.number().int().min(1).max(100),
    previousResult: z.number().int().min(1).max(100).optional(),
    rolledAt: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('wheel'),
    choices: z.array(caption.min(1)).min(2).max(24),
    result: z.number().int().min(-1).max(23),
    rolledAt: z.number().int().nonnegative(),
  }),
  z.object({ kind: z.literal('icon'), icon: z.enum(icons) }),
  z.object({
    kind: z.literal('file'),
    assetId: z.string().uuid(),
    title: caption,
    mime: z.string().max(150),
    preview: z.boolean(),
    page: z.number().int().min(0).max(127),
    total: z.number().int().min(0).max(128),
    bookmark: z.boolean(),
    extracted: z.boolean().optional(),
    previewRevision: z.literal(1).optional(),
    previewError: z.string().max(200).optional(),
  }),
]);
export type Widget = z.infer<typeof widgetSchema>;
