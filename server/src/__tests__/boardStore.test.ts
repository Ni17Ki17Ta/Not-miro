import { describe, expect, it } from 'vitest';
import { changeTimer, emptyCollaboration } from '../services/collaborationState.js';
import { widgetSchema } from '../socket/widgetSchema.js';

describe('stored board widgets', () => {
  it('preserves the source page of an extracted file', () => {
    const file = {
      kind: 'file',
      assetId: 'f767a029-5f5e-441a-a4d3-83fd3d5dfe85',
      title: 'Report',
      mime: 'application/pdf',
      preview: true,
      page: 2,
      total: 3,
      bookmark: false,
      extracted: true,
    };
    expect(widgetSchema.parse(file)).toEqual(file);
    expect(widgetSchema.safeParse({ ...file, page: 128 }).success).toBe(false);
  });
  it('resumes a paused timer using only its persisted remaining time', () => {
    const started = changeTimer(emptyCollaboration.timer, 'start', 30, 100);
    const paused = changeTimer(started, 'pause', undefined, 10100);
    expect(paused).toEqual({ duration: 30000, remaining: 20000, endsAt: null });
    expect(changeTimer(paused, 'resume', undefined, 80000).endsAt).toBe(100000);
  });
});
