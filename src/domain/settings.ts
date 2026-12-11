/**
 * API key checks for Settings. Messages never repeat the key (decision 0008:
 * the key is never logged, shown or put in error messages).
 */
export type KeyCheck = { ok: true; key: string } | { ok: false; message: string };

const ANTHROPIC_KEY = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

export function checkApiKey(input: string): KeyCheck {
  const key = input.trim();
  if (!key) return { ok: false, message: 'Paste your API key.' };
  if (!ANTHROPIC_KEY.test(key)) {
    return {
      ok: false,
      message: 'That doesn’t look like an Anthropic API key. Those start with “sk-ant-”.',
    };
  }
  return { ok: true, key };
}

/** The only way a key is ever shown: its last 4 characters. */
export function keyHint(key: string): string {
  return `••••${key.slice(-4)}`;
}
