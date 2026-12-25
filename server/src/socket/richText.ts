import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const webLink = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return /^https?:\/\//i.test(value) && !url.username && !url.password;
    } catch {
      return false;
    }
  });
const inline = z.object({
  fontFamily: z
    .string()
    .regex(/^[\p{L}\p{N} ,-]+$/u)
    .max(64)
    .optional(),
  fontSize: z.number().min(6).max(300).optional(),
  color: color.optional(),
  highlight: color.nullable().optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  link: webLink.nullable().optional(),
});
const offsets = z.number().int().min(0).max(20000);
const paragraph = z.object({
  align: z.enum(['left', 'center', 'right']).optional(),
  list: z.enum(['none', 'bullet', 'number']).optional(),
});
export const richTextSchema = z
  .object({
    style: inline.optional(),
    runs: z
      .array(z.object({ start: offsets, end: offsets, style: inline }))
      .max(1500)
      .optional(),
    paragraphs: z.record(z.string().regex(/^\d{1,5}$/), paragraph).optional(),
  })
  .refine(
    (value) =>
      (value.runs ?? []).every(
        (run, i, runs) => run.start < run.end && (!i || runs[i - 1].end <= run.start),
      ) && Object.keys(value.paragraphs ?? {}).length <= 2000,
  );
export type RichText = z.infer<typeof richTextSchema>;
export type InlineStyle = z.infer<typeof inline>;
export type ParagraphStyle = z.infer<typeof paragraph>;
