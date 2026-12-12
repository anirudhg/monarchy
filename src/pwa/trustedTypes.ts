/**
 * The app's one Trusted Types policy (decision 0008, safeguard 8). The CSP requires
 * Trusted Types for scripts, so a plain string can't reach a script sink such as
 * innerHTML or a script's src. The service worker registration passes its URL as a
 * string, so the `default` policy lets exactly that URL through and nothing else.
 * It has no createHTML or createScript, so HTML and script strings are always refused.
 */

interface TrustedTypesHost {
  trustedTypes?: {
    createPolicy(
      name: string,
      rules: { createScriptURL: (input: string) => string | null },
    ): unknown;
  };
}

/** Whether `input` is this app's own service worker script. */
export function isServiceWorkerUrl(input: string, pageUrl: string, base: string): boolean {
  try {
    const url = new URL(input, pageUrl);
    const expected = new URL(`${base}sw.js`, pageUrl);
    return url.origin === expected.origin && url.pathname === expected.pathname;
  } catch {
    return false;
  }
}

export function installTrustedTypesPolicy(
  // TypeScript's DOM types don't include Trusted Types yet.
  host: TrustedTypesHost = window as TrustedTypesHost,
  pageUrl: string = location.href,
  base: string = import.meta.env.BASE_URL,
): void {
  host.trustedTypes?.createPolicy('default', {
    createScriptURL: (input) => (isServiceWorkerUrl(input, pageUrl, base) ? input : null),
  });
}
