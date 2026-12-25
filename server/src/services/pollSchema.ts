import { z } from 'zod';

const optionInput = z.object({
  label: z.string().trim().min(1).max(200),
  elementId: z.string().min(1).max(128).optional(),
});

export const pollOptions = z.array(optionInput.extend({ id: z.string().uuid() }));
export const pollAction = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    id: z.string().uuid(),
    question: z.string().trim().min(1).max(300),
    options: z.array(optionInput).min(2).max(12),
  }),
  z.object({ type: z.literal('vote'), id: z.string().uuid(), optionId: z.string().uuid() }),
  z.object({ type: z.literal('end'), id: z.string().uuid() }),
]);

export type PollAction = z.infer<typeof pollAction>;
export type PollOption = z.infer<typeof pollOptions>[number];

export type Poll = {
  id: string;
  creatorId: string | null;
  question: string;
  startedAt: string;
  endedAt: string | null;
  options: PollOption[];
  myVote: string | null;
  results: { total: number; counts: Record<string, number> } | null;
};
