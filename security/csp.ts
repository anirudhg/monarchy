/**
 * Content Security Policy for the built app.
 *
 * The core guarantee: the app may only talk to its own origin. Financial data
 * lives on the device and must never leave it, so `connect-src` is 'self' and
 * nothing else. See docs/decisions/0003-content-security-policy.md.
 *
 * Delivered as a <meta> tag because GitHub Pages cannot set response headers.
 * (A meta CSP cannot use frame-ancestors, report-uri or sandbox; we accept that.)
 *
 * Any change here is a security change: security/csp.test.ts enforces the
 * invariants and will fail if the policy is loosened.
 */
export const CSP_DIRECTIVES = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'font-src': ["'self'"],
  'connect-src': ["'self'"],
  'manifest-src': ["'self'"],
  'worker-src': ["'self'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
} as const satisfies Record<string, readonly string[]>;

export type CspDirectives = Record<string, readonly string[]>;

export function serializeCsp(directives: CspDirectives = CSP_DIRECTIVES): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

export function cspMetaTag(directives: CspDirectives = CSP_DIRECTIVES): string {
  return `<meta http-equiv="Content-Security-Policy" content="${serializeCsp(directives)}" />`;
}
