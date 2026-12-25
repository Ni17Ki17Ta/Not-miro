import { z } from 'zod';
export const roleSchema = z.enum(['editor', 'commenter', 'viewer']);
export type MemberRole = z.infer<typeof roleSchema>;
export type BoardRole = MemberRole | 'owner';
const audience = z.enum(['owner', 'editor', 'commenter', 'viewer']);
export const permissionsSchema = z.object({
  export: audience,
  removeOthers: audience,
  timer: audience,
  lock: audience,
  hideFrames: audience,
  managePolls: audience.default('editor'),
  vote: audience.default('viewer'),
});
export const defaultPermissions: Permissions = {
  export: 'viewer',
  removeOthers: 'owner',
  timer: 'editor',
  lock: 'editor',
  hideFrames: 'editor',
  managePolls: 'editor',
  vote: 'viewer',
};
export type Permissions = z.infer<typeof permissionsSchema>;
const rank = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
export function allows(role: BoardRole, minimum: BoardRole) {
  return rank[role] >= rank[minimum];
}
export function boardPermissions(input: unknown) {
  const res = permissionsSchema.safeParse(input);
  return res.success ? res.data : defaultPermissions;
}
export function inviteRole(
  publicRole: string | null | undefined,
  tokenValid: boolean,
  signedIn: boolean
): BoardRole | null {
  if (!tokenValid) return null;
  if (publicRole === 'viewer') return 'viewer';
  if (!signedIn) return null;
  if (publicRole === 'editor' || publicRole === 'commenter') return publicRole;
  return publicRole == null ? 'editor' : null;
}
