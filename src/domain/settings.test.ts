import { describe, expect, it } from 'vitest';
import { checkApiKey, keyHint } from './settings';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

describe('checkApiKey', () => {
  it('accepts an Anthropic key, trimming spaces around it', () => {
    expect(checkApiKey(`  ${KEY}\n`)).toEqual({ ok: true, key: KEY });
  });

  it('refuses blanks, other formats and keys with spaces inside, without echoing them', () => {
    for (const input of [
      '',
      '   ',
      'sk-proj-abcdefghijklmnopqrstuvwxyz',
      'sk-ant-short',
      'sk-ant-api03 abc def ghi jkl mno pqr',
    ]) {
      const result = checkApiKey(input);
      expect(result.ok, input).toBe(false);
      if (!result.ok && input.trim()) expect(result.message).not.toContain(input.trim());
    }
  });
});

describe('keyHint', () => {
  it('shows only the last 4 characters', () => {
    expect(keyHint(KEY)).toBe('••••WXYZ');
    expect(keyHint(KEY)).not.toContain('sk-ant');
  });
});
