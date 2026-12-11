# 0012. AI may also see past filings as examples

**Status:** Accepted (2026-12-11), product decision by the user. Amends 0008 (what may be sent).
Implementation is planned for milestone 3.

## Context

Decision 0008 allows sending only `{ merchant, bankCategory }` for each transaction AI files.
That can't teach AI personal habits: whether Costco is Groceries or Shopping, for example.
Showing AI how the user already filed similar merchants is likely the biggest accuracy gain
(the AI accuracy doc, lever 5).

## Decision

Each AI request may also include **up to about 50 past filings as examples**: a merchant name
and the sub-category it was filed under, taken only from transactions filed by hand or by a rule.

Still never sent: amounts, dates, raw bank descriptions, account names or numbers, notes, or
any other field.

The complete list of what may be sent lives in one place, the README's
[What AI sees](../../README.md#what-ai-sees). Anything added to it needs a decision record and
the user's sign-off first.

### Safeguards (in addition to all of 0008's)

1. The one choke-point module's typed allowlist grows to
   `{ merchant, bankCategory }` per transaction plus `{ merchant, subcategoryKey }` per example.
   Tests feed it full transactions and assert that no other field appears in the request body.
2. At most 50 examples per request, enforced in that module and covered by a test.
3. Examples come only from filings by the user (by hand or by a rule), never from AI's own picks.

## Consequences

- More merchant names leave the device: the user's filed merchants, not just new ones.
- The future proxy (0008, "Possible future fix") must allow the example list too.
- With AI off, nothing changes: nothing leaves the device.
