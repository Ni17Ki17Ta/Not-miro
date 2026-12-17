import { z } from 'zod';
export const reactions = [
  'thumb-up',
  'heart',
  'star',
  'plus-one',
  'thumb-down',
  'question',
  'check',
  'cross',
] as const;
const coord = z.number().finite().min(-10000000).max(10000000);
export const reactionSchema = z.object({ icon: z.enum(reactions), x: coord, y: coord });
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('note'), text: z.string().max(50000) }),
  z.object({
    type: z.literal('comment'),
    text: z.string().trim().min(1).max(5000),
    point: z.object({ x: coord, y: coord }).optional(),
    elementId: z.string().max(128).optional(),
  }),
  z.object({
    type: z.literal('reply'),
    threadId: z.string().uuid(),
    text: z.string().trim().min(1).max(5000),
  }),
  z.object({ type: z.literal('resolve'), threadId: z.string().uuid(), resolved: z.boolean() }),
  z.object({
    type: z.literal('timer'),
    action: z.enum(['start', 'pause', 'resume', 'reset']),
    seconds: z.number().int().min(1).max(21600).optional(),
  }),
]);
type Message = { id: string; userId: string; name: string; text: string; createdAt: number };
type Thread = {
  id: string;
  point?: { x: number; y: number };
  elementId?: string;
  resolved: boolean;
  messages: Message[];
};
export type Collaboration = {
  note: string;
  threads: Thread[];
  timer: { duration: number; remaining: number; endsAt: number | null };
};
export const emptyCollaboration: Collaboration = {
  note: '',
  threads: [],
  timer: { duration: 300000, remaining: 300000, endsAt: null },
};
export function collaboration(value: unknown): Collaboration {
  if (value && typeof value === 'object' && 'threads' in value && 'timer' in value)
    return value as Collaboration;
  return structuredClone(emptyCollaboration);
}
export function changeTimer(
  timer: Collaboration['timer'],
  action: 'start' | 'pause' | 'resume' | 'reset',
  seconds: number | undefined,
  now: number
) {
  if (action === 'start') {
    const duration = (seconds ?? 300) * 1000;
    return { duration, endsAt: now + duration, remaining: duration };
  }
  if (action === 'pause')
    return {
      ...timer,
      endsAt: null,
      remaining: timer.endsAt === null ? timer.remaining : Math.max(0, timer.endsAt - now),
    };
  if (action === 'resume')
    return timer.endsAt !== null || !timer.remaining
      ? timer
      : { ...timer, endsAt: now + timer.remaining };
  return { ...timer, remaining: timer.duration, endsAt: null };
}
