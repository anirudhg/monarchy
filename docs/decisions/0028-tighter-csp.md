# 0028. A tighter CSP, pinned whole in its test

**Status:** Accepted (2026-12-16). From the security audit (findings F9, F12); the user signed off
in chat.

## Context

Decision 0003's policy allowed `data:` images and fonts from the app. Nothing uses either: the
build has no `data:` URLs or web fonts, the bank logos are inline SVG (not images), and the app
uses the phone's own font, which needs no permission. Allowances nothing uses are only room for an
attack.

The tripwire test pinned some directives (default, connect, script, base, form, Trusted Types)
but not the rest, so adding a source to `img-src`, `worker-src` or a new directive such as
`script-src-elem` would have passed it.

## Decision

- `img-src` is `'self'` only, and `font-src` is gone (`default-src 'none'` blocks fonts).
- `security/csp.test.ts` checks the whole policy against a copy written out in the test, so any
  change at all fails until a decision record and the user's sign-off say otherwise. `data:` joins
  the schemes no directive may allow.

## Consequences

- A future image or font has to ship as a file, not a `data:` URL, and adding font-src back
  needs sign-off.
