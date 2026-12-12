import { describe, expect, it } from 'vitest';
import { AI_SETUP_STEPS, resumeAiSetup } from './aiSetup';

describe('AI_SETUP_STEPS', () => {
  it('walks from a Console account to pasting the key', () => {
    expect(AI_SETUP_STEPS.map((s) => s.id)).toEqual([
      'account',
      'credits',
      'workspace',
      'key',
      'paste',
    ]);
  });

  it('only links to Anthropic’s own sites', () => {
    for (const step of AI_SETUP_STEPS)
      for (const link of step.links)
        expect(link.url).toMatch(/^https:\/\/(platform|support)\.claude\.com\//);
  });
});

describe('resumeAiSetup', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  it('resumes a walkthrough left in the last 30 minutes', () => {
    expect(resumeAiSetup({ step: 3, at: '2026-12-12T09:45:00Z' }, now)).toBe(3);
  });

  it('starts over after 30 minutes, or with nothing saved', () => {
    expect(resumeAiSetup({ step: 3, at: '2026-12-12T09:29:00Z' }, now)).toBeNull();
    expect(resumeAiSetup(null, now)).toBeNull();
  });

  it('ignores a step that no longer exists', () => {
    expect(resumeAiSetup({ step: 9, at: '2026-12-12T09:59:00Z' }, now)).toBeNull();
    expect(resumeAiSetup({ step: -1, at: '2026-12-12T09:59:00Z' }, now)).toBeNull();
  });
});
