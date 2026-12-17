import { describe, expect, it } from 'vitest';
import {
  allows,
  boardPermissions,
  defaultPermissions,
  inviteRole,
} from '../services/accessPolicy.js';

describe('board roles', () => {
  it('lets anonymous visitors use only an enabled viewer link', () => {
    expect(inviteRole('viewer', true, false)).toBe('viewer');
    expect(inviteRole('editor', true, false)).toBeNull();
    expect(inviteRole('none', true, true)).toBeNull();
    expect(inviteRole('viewer', false, false)).toBeNull();
  });
  it('preserves authenticated invitation behavior for old boards', () => {
    expect(inviteRole(null, true, true)).toBe('editor');
    expect(inviteRole(null, true, false)).toBeNull();
    expect(boardPermissions(null)).toEqual(defaultPermissions);
  });
  it('enforces separate configured permission thresholds', () => {
    const rules = boardPermissions({ ...defaultPermissions, export: 'owner', timer: 'commenter' });
    expect(allows('editor', rules.export)).toBe(false);
    expect(allows('commenter', rules.timer)).toBe(true);
    expect(allows('viewer', rules.timer)).toBe(false);
  });
});
