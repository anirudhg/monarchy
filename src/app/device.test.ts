import { describe, expect, it } from 'vitest';
import { consoleHref, isAppleMobile } from './device';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const IPAD_AS_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

describe('isAppleMobile', () => {
  it('spots iPhones, and iPads that say they are Macs', () => {
    expect(isAppleMobile({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: IPAD_AS_MAC, maxTouchPoints: 5 })).toBe(true);
  });

  it('leaves out Macs and Android', () => {
    expect(isAppleMobile({ userAgent: IPAD_AS_MAC, maxTouchPoints: 0 })).toBe(false);
    expect(isAppleMobile({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(false);
  });
});

describe('consoleHref', () => {
  it('asks iOS for Safari, and is a plain link everywhere else', () => {
    expect(consoleHref('/keys/api-keys', true)).toBe(
      'x-safari-https://platform.claude.com/keys/api-keys',
    );
    expect(consoleHref('/keys/api-keys', false)).toBe('https://platform.claude.com/keys/api-keys');
  });
});
