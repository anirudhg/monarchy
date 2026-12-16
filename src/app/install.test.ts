import { describe, expect, it } from 'vitest';
import { installHelp, isStandalone } from './install';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';

const iphone = { userAgent: IPHONE, maxTouchPoints: 5 };
const android = { userAgent: ANDROID, maxTouchPoints: 5 };
const mac = { userAgent: MAC, maxTouchPoints: 0 };

describe('installHelp', () => {
  it('shows nothing once Monarchy is on the Home Screen', () => {
    expect(installHelp({ standalone: true, device: iphone, canPrompt: false })).toBeNull();
    expect(installHelp({ standalone: true, device: android, canPrompt: true })).toBeNull();
  });

  it('gives iPhones the Share steps: Safari has no install button', () => {
    expect(installHelp({ standalone: false, device: iphone, canPrompt: false })).toBe('iphone');
  });

  it('offers the browser’s own install where there is one, and steps on Android otherwise', () => {
    expect(installHelp({ standalone: false, device: android, canPrompt: true })).toBe('prompt');
    expect(installHelp({ standalone: false, device: mac, canPrompt: true })).toBe('prompt');
    expect(installHelp({ standalone: false, device: android, canPrompt: false })).toBe('android');
  });

  it('leaves computers alone', () => {
    expect(installHelp({ standalone: false, device: mac, canPrompt: false })).toBeNull();
  });
});

describe('isStandalone', () => {
  const media = (matches: boolean) => () => ({ matches });

  it('is true when opened from the Home Screen', () => {
    expect(isStandalone({ matchMedia: media(true), navigator: {} })).toBe(true);
    // Older iOS only says so through navigator.standalone.
    expect(isStandalone({ matchMedia: media(false), navigator: { standalone: true } })).toBe(true);
  });

  it('is false in a browser tab, or without matchMedia', () => {
    expect(isStandalone({ matchMedia: media(false), navigator: {} })).toBe(false);
    expect(isStandalone({ navigator: {} })).toBe(false);
  });
});
