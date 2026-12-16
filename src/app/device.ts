/** What's needed from `navigator` to tell the device apart (injected, so tests can pass fakes). */
export interface DeviceInfo {
  userAgent: string;
  maxTouchPoints: number;
}

/** iPhone or iPad. iPads say they're Macs, but Macs have no touch screen. */
export function isAppleMobile({ userAgent, maxTouchPoints }: DeviceInfo): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * A page on another site: the Claude Console, or a bank's. A home-screen app on iOS opens
 * outside links in an in-app browser that covers the app and forgets the sign-in, so on iOS
 * this asks for Safari instead (`x-safari-https:`, undocumented, checked on the phone).
 * Elsewhere it's a plain link: Android opens it in a Chrome tab.
 */
export function siteHref(host: string, path: string, inSafari: boolean): string {
  return `${inSafari ? 'x-safari-https' : 'https'}://${host}${path}`;
}

/** A Claude Console page. */
export function consoleHref(path: string, inSafari: boolean): string {
  return siteHref('platform.claude.com', path, inSafari);
}
