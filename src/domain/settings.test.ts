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

describe('checkApiKey for OpenAI', () => {
  const OPENAI = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-wxyz';

  it('accepts an OpenAI key, project or not, trimming spaces around it', () => {
    expect(checkApiKey(`  ${OPENAI}\n`, 'openai')).toEqual({ ok: true, key: OPENAI });
    const plain = 'sk-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    expect(checkApiKey(plain, 'openai')).toEqual({ ok: true, key: plain });
  });

  it('refuses an Anthropic key, saying which it is, and other formats, without echoing them', () => {
    const anthropic = checkApiKey(KEY, 'openai');
    expect(anthropic).toEqual({
      ok: false,
      message: 'That’s an Anthropic key. Choose Claude above, or paste an OpenAI key.',
    });
    expect(checkApiKey(OPENAI)).toEqual({
      ok: false,
      message: 'That’s an OpenAI key. Choose OpenAI above, or paste an Anthropic key.',
    });
    for (const input of [
      '',
      'sk-short',
      'pk-AbCdEfGhIjKlMnOpQrStUvWxYz0123',
      'sk-proj abc def ghi jkl mno',
    ]) {
      const result = checkApiKey(input, 'openai');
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
