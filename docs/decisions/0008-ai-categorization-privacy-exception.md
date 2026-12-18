# 0008. Privacy exception: optional AI categorization via the Anthropic API

**Status:** Accepted (2026-12-09), product decision by the user. Implemented in v0.11 (Dec 2026):
`src/ai/categorize.ts`, `security/csp.ts` and `src/pwa/trustedTypes.ts`. Requests use plain
`fetch`, not the SDK, to keep dependencies down.
Amended by [0012](0012-ai-past-filings-as-examples.md): past filings may be sent as examples.
Amended by [0034](0034-openai-as-a-second-ai-provider.md): an OpenAI key may be used instead,
so `https://api.openai.com` is allowed too, with every safeguard here.
Amended in v0.76.0 (user's sign-off, Dec 2026): adding a key turns AI on; see safeguard 1.

## ⚠️ What this changes

Before: the app can't send anything off the device. After: **the app can send data to exactly
one outside address, `https://api.anthropic.com`.** The user chose this knowingly, with the AI off by default.

## Context

The spec wants rules-first categorization, with an AI proposal for transactions no rule matches.
There is no backend, so the phone calls the Anthropic API directly with the user's own API key, stored on the device.

## Decision

Only the **merchant name** and the **bank's own category** may be sent. Never amounts, dates,
account names or numbers, descriptions beyond the merchant, notes, or any other field.

### Required safeguards (all must ship with the feature)

1. **Off by default.** Nothing is sent without a key. Adding one (pasting it on Set up AI) is the
   choice to use AI, so it turns on "Categorize new imports with AI"; the switch turns it off, and
   removing the key turns it off with it. Before v0.76.0 the switch had to be turned on as well;
   the user asked for this change and signed it off (Dec 2026). Adding a key sends nothing by
   itself: AI runs at the next import, or when you tap Categorize now.
2. **CSP allows exactly `https://api.anthropic.com`** in `connect-src`: no wildcards, no other
   hosts. The CSP tripwire tests change to allow that one origin and still fail on anything else.
3. **One choke point.** A single module builds the request from a typed allowlist
   (`{ merchant, bankCategory }`). Tests feed it full transactions and assert that no amount,
   date, account or other field appears anywhere in the request body.
4. **Minimal sending.** Each unique merchant is sent once; answers are cached on the device.
5. **Constrained output.** The model must return one of the household's sub-category keys.
   Anything else is discarded. Output is never rendered as HTML, which protects against
   prompt injection through merchant names.
6. **Key handling.** The key is stored only in on-device storage and never logged, shown
   (only the last 4 characters), exported or included in error messages. "Remove key" deletes it.
7. **Request hygiene:** `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, and the required
   `anthropic-dangerous-direct-browser-access` header.
8. **Harden the CSP further:** add Trusted Types (`require-trusted-types-for 'script'`) to block
   DOM-based script injection, so code that would read the key can't get in.
9. **Recommended key setup (user):** a dedicated Anthropic workspace and key for Monarchy, with a
   low monthly spend limit. Rotate it if anything looks wrong.

## Known residual risks

- **Exfiltration through the allowed host.** If malicious code ever got into the app (a
  compromised dependency or GitHub account), it could send data to `api.anthropic.com` using
  _the attacker's own_ API key, landing in the attacker's Anthropic account. The CSP can't tell
  keys apart. The safeguards above make injection hard but can't rule it out.
- **Server-side tools.** The Anthropic API offers server-side tools such as web fetch and web
  search. Injected code could ask the model to fetch an attacker's URL with data in it, even
  using the user's own key, so data would leave via Anthropic's servers. Our own requests never
  enable tools, but the CSP can't stop injected code from doing so. Mitigation: see "Accepted for now" below.
- **Stored key readable by same-origin code.** Any script running on the app's origin can read
  it (see 0009 for who shares the origin).
- Merchant names and bank categories sent to Anthropic are subject to Anthropic's API data policies.

## Accepted for now (2026-12-09)

The user plans to leave the AI on. The two exfiltration risks above (attacker's own key, server-side
tools) are **accepted for now**, mitigated by making injection unlikely: few dependencies,
Trusted Types, the strict CSP, a locked-down GitHub account, and a dedicated low-limit key.
The user should also check whether the Anthropic account can disable server-side tools (web
fetch/search) for that key's workspace.

**Possible future fix:** a stateless proxy (e.g. a Cloudflare Worker) holding the key and
forwarding only a fixed request shape: fixed model and prompt, `{ merchant, bankCategory }` only,
no tools, size limits, no storage. The CSP would then allow only the proxy, closing both routes.
Tracked in PLAN.md under "Backlog".

## Consequences

- With the AI off, categorization uses rules and the bank's categories only, and nothing leaves the device.
- Turning the AI on is a conscious choice: adding a key on Set up AI, which says what AI sees.
