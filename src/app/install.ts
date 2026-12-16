import { isAppleMobile, type DeviceInfo } from './device';

/**
 * Which help to give for putting Monarchy on the Home Screen:
 * - `iphone`: Safari's Share steps. iOS has no install prompt, and a Home Screen app keeps
 *   its own storage, apart from Safari's, so this comes before the first import.
 * - `prompt`: the browser offered its own install (`beforeinstallprompt`, Chrome and Edge).
 * - `android`: the browser menu, where it offered none.
 * - `null`: already on the Home Screen, or a computer.
 */
export type InstallHelp = 'iphone' | 'prompt' | 'android';

export function installHelp({
  standalone,
  device,
  canPrompt,
}: {
  standalone: boolean;
  device: DeviceInfo;
  canPrompt: boolean;
}): InstallHelp | null {
  if (standalone) return null;
  if (isAppleMobile(device)) return 'iphone';
  if (canPrompt) return 'prompt';
  if (/Android/.test(device.userAgent)) return 'android';
  return null;
}

/** What's needed from `window` to tell (injected, so tests can pass fakes). */
export interface DisplayInfo {
  matchMedia?: (query: string) => { matches: boolean };
  navigator: object;
}

/** Opened from the Home Screen, not in a browser tab. */
export function isStandalone(win: DisplayInfo = window): boolean {
  if (win.matchMedia?.('(display-mode: standalone)').matches) return true;
  // iOS before 16.4 says so only here, a property the DOM types don't have.
  return Reflect.get(win.navigator, 'standalone') === true;
}
