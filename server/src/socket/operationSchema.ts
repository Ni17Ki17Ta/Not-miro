import { z } from 'zod';
const coordinate = z.number().finite().min(-10_000_000).max(10_000_000);
const element = z.object({
  id: z.string().min(1).max(128),
  type: z.enum(['pen','rect','ellipse','line','arrow','text','sticky','image','triangle','diamond','star','polyline']),
  x: coordinate, y: coordinate,
  width: coordinate.optional(), height: coordinate.optional(), radius: coordinate.optional(),
  points: z.array(coordinate).max(100_000).refine(p => p.length % 2 === 0).optional(),
  text: z.string().max(20_000).optional(), fontSize: z.number().finite().min(1).max(10_000).optional(),
  fontFamily: z.string().max(200).optional(), color: z.string().max(128), fill: z.string().max(128).optional(),
  strokeWidth: z.number().finite().min(0).max(1000),
  lineStyle: z.enum(['solid','dashed','dotted','wavy']).optional(),
  imageUrl: z.string().max(2 * 1024 * 1024).regex(/^data:image\/(?:png|jpeg|webp|gif);base64,/).optional(),
  zIndex: z.number().finite().min(1).max(10).optional(),
  createdBy: z.string().max(128), version: z.number().finite(), updatedAt: z.number().finite(),
});
export const operationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add'), element }), z.object({ type: z.literal('update'), element }),
  z.object({ type: z.literal('remove'), elementId: z.string().min(1).max(128), createdBy: z.string().max(128) }),
  z.object({ type: z.literal('clear'), byUserId: z.string().max(128) }),
]);
