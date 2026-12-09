# 0008. Privacy exception: optional AI categorization via the Anthropic API

**Status:** Accepted (2026-12-09), product decision by Ani. Implementation is planned for milestone 3.

## ⚠️ What this changes

Before: the app can't send anything off the device. After: **the app can send data to exactly
one outside address, `https://api.anthropic.com`.** Ani chose this knowingly, with the AI off by default.

## Context

The spec wants rules-first categorization, with an AI proposal for transactions no rule matches.
There is no backend, so the phone calls the Anthropic API directly with Ani's own API key, stored on the device.

## Decision

Only the **merchant name** and the **bank's own category** may be sent. Never amounts, dates,
account names or numbers, descriptions beyond the merchant, notes, or any other field.

### Required safeguards (all must ship with the feature)

1. **Off by default.** It needs an explicit Settings toggle and a key.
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
  using Ani's own key, so data would leave via Anthropic's servers. Our own requests never
  enable tools, but the CSP can't stop injected code from doing so. Mitigation under discussion
  (2026-12-09): a stateless proxy that enforces a fixed request shape, or disabling these tools
  in the Anthropic Console if the account allows it.
- **Stored key readable by same-origin code.** Any script running on the app's origin can read
  it (see 0009 for who shares the origin).
- Merchant names and bank categories sent to Anthropic are subject to Anthropic's API data policies.

## Consequences

- With the AI off, categorization uses rules and the bank's categories only, and nothing leaves the device.
- Turning the AI on is a conscious choice, explained on the Settings screen.
