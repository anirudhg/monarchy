/**
 * Content Security Policy for the built app.
 *
 * The core guarantee: the app may only talk to its own origin, plus exactly one
 * outside address for optional AI categorizing, https://api.anthropic.com (decision
 * 0008). See docs/decisions/0003-content-security-policy.md.
 *
 * Trusted Types (0008, safeguard 8) block DOM script injection: strings can't
 * reach script sinks such as innerHTML. The one policy, `default`, only lets the
 * service worker’s own URL through (src/pwa/trustedTypes.ts).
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
  'connect-src': ["'self'", 'https://api.anthropic.com'],
  'manifest-src': ["'self'"],
  'worker-src': ["'self'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
  'require-trusted-types-for': ["'script'"],
  'trusted-types': ['default'],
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
