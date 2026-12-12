# 0014. AI may be asked about merchants you already filed, to check its accuracy

**Status:** Withdrawn (2026-12-12), by the user, in v0.16. It was accepted and shipped in v0.15,
then removed: too complex for the MVP. Instead, Settings logs AI's picks and how many the user
changed, by month, on the phone; nothing extra is sent. 0008 and 0012 stand as they were.

## Context

PLAN.md sets a target for AI categorizing: agree with the user on 9 in 10 picks, and say unsure
on fewer than 1 in 5. Measuring that means asking AI about merchants the user has already
filed and comparing. Until now only new merchants (and up to 50 filed ones, as examples) could
be sent.

## Decision

An **accuracy check**, started by hand from Settings, may send up to **200 merchants the user
has filed** (by hand or by a rule), each as `{ merchant, bankCategory }`: the same fields, and
the same request, as AI categorizing.

- Each request's examples (0012) come only from **other** merchants, so AI never sees the
  answer it's being tested on.
- Nothing is saved: no AI answers are stored and no transaction changes. The result (how often
  AI agreed, how often it was unsure, and where it disagreed) is shown and then forgotten.
- Before it starts, it says how many merchants it will send.

Still never sent: amounts, dates, raw bank descriptions, account names or numbers, notes, or
any other field. The README's [What AI sees](../../README.md#what-ai-sees) is updated to match.

### Safeguards (in addition to all of 0008's and 0012's)

1. It uses the same choke-point module and request builder (`src/ai/categorize.ts`), so the
   same allowlist and tests apply.
2. At most 200 merchants (2 requests), enforced in `src/storage/ai.ts` and covered by a test.
3. A test checks that no request's examples include a merchant that request asks about.

## Consequences

- More of the user's filed merchant names can leave the device, but only when they start a check.
- A stronger model, if the check shows the target is missed, needs its own decision and the
  user's OK.

## Why it was withdrawn

The first real run agreed on 0 of 34. Two flaws in the check, not in AI, explain most of it: all
34 merchants went in one request, so excluding the merchants being asked about left no examples;
and the merchants the user had filed by hand were mostly ones AI had already been unsure of.
Fixing it would have added more machinery, so the user chose the simpler monthly log instead.
