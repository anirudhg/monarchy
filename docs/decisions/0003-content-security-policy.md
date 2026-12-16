# 0003. Strict Content Security Policy: no off-origin requests

**Status:** Accepted (2026-12-08). Tightened by 0028: no `data:` images or fonts.

## Context

If any code in the app (ours, or from a compromised dependency) tried to send data off
the device, nothing would stop it by default.

## Decision

Ship a CSP (`security/csp.ts`) with `default-src 'none'` and `connect-src 'self'`, and
only `'self'` for scripts, styles and workers. No inline scripts, `eval`, wildcards or remote hosts.
It's delivered as a `<meta>` tag injected at build time (GitHub Pages can't set headers; the
dev server needs inline scripts).

Tripwires: `security/csp.test.ts` fails if the policy is loosened.
`e2e/app.spec.ts` checks that the built page carries the policy and that `fetch` and
image requests to other origins are blocked before they reach the network.

## Consequences

- No CDNs, web fonts, analytics or remote APIs. Everything is bundled.
- SQLite WASM, if adopted, will need `'wasm-unsafe-eval'` in `script-src`. That change
  needs its own decision record.
- A meta-tag CSP can't set `frame-ancestors`. Clickjacking risk is low for this app.
- Limit: the CSP is part of the deployed code, so a malicious deploy could remove it (see 0004).
