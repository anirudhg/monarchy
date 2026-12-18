/**
 * API key checks for Settings. Messages never repeat the key (decision 0008:
 * the key is never logged, shown or put in error messages).
 */
import type { Settings } from './model';

export type KeyCheck = { ok: true; key: string } | { ok: false; message: string };

/** Whose API categorizes: Anthropic's (Claude) or OpenAI's (decision 0034). */
export type AiProvider = NonNullable<Settings['aiProvider']>;

const ANTHROPIC_KEY = /^sk-ant-[A-Za-z0-9_-]{20,}$/;
// OpenAI keys: "sk-proj-…", "sk-svcacct-…" or plain "sk-…"; never "sk-ant-".
const OPENAI_KEY = /^sk-(?!ant-)[A-Za-z0-9_-]{20,}$/;

export function checkApiKey(input: string, provider: AiProvider = 'anthropic'): KeyCheck {
  const key = input.trim();
  if (!key) return { ok: false, message: 'Paste your API key.' };
  if (provider === 'anthropic') {
    if (ANTHROPIC_KEY.test(key)) return { ok: true, key };
    if (OPENAI_KEY.test(key)) {
      return {
        ok: false,
        message: 'That’s an OpenAI key. Choose OpenAI above, or paste an Anthropic key.',
      };
    }
    return {
      ok: false,
      message: 'That doesn’t look like an Anthropic API key. Those start with “sk-ant-”.',
    };
  }
  if (OPENAI_KEY.test(key)) return { ok: true, key };
  if (ANTHROPIC_KEY.test(key)) {
    return {
      ok: false,
      message: 'That’s an Anthropic key. Choose Claude above, or paste an OpenAI key.',
    };
  }
  return {
    ok: false,
    message: 'That doesn’t look like an OpenAI API key. Those start with “sk-”.',
  };
}

/** The only way a key is ever shown: its last 4 characters. */
export function keyHint(key: string): string {
  return `••••${key.slice(-4)}`;
}
