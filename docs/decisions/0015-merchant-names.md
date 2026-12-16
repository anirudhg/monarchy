# 0015. Merchant names: known brands, and cleaning up stored names again

**Status:** Accepted (2026-12-12), approved by the user in chat.

## Context

Merchant names come from cleaning up the bank's text (`src/import/merchant.ts`). Big brands
came through in many spellings ("Amzn Mktp US", "Amazon.Com", "Apple.Com/Bill"), which split
one merchant into several for rules, AI answers and picker guesses.

## Decision

- **A brand table** (`src/import/brands.ts`): about 40 big brands, each a pattern on the start
  of the description, tried after bank prefixes and again after payment processor prefixes.
  Every brand has a made-up test example. Payment apps (Zelle, Venmo) are left out on
  purpose: their text names who was paid.
- **The bank's text is shown on the transaction sheet** when it differs from the name, in case
  the name is unclear.
- **Stored names are cleaned up again, once per cleanup version** (`MERCHANT_CLEANUP_VERSION`,
  stored in settings), at startup instead of in a migration, so improving the cleanup later
  needs no schema change.
- **Rules follow the new names when that's safe.** A rule that matches fewer transactions
  after a cleanup gets the new name as its text, but only if the rule then matches exactly
  the transactions it matched before ("Whole Foods Market" → "Whole Foods"). Otherwise it's
  left as it is and listed in Settings to check ("Amzn Mktp" → "Amazon" would also catch
  Amazon Prime). Settings lists both until dismissed.
- **AI answers follow the new name**, so a merchant isn't asked again.
- **No renaming by hand yet.** Deferred by the user. Lifted on 2026-12-15 (user, to tell Uber One
  from Uber rides): a rule can rename what it matches (decision 0011 addendum).
- **Uber One** is its own brand (2026-12-15, cleanup version 2), before Uber, like Uber Eats.
- _*New York Times, Clear, and Hulu as "HLU*"_* added (2026-12-16, cleanup version 3).

## Consequences

- Dedup never uses the merchant name (0010), so none of this can create duplicates.
- Changing the brand table renames existing transactions: bump `MERCHANT_CLEANUP_VERSION`.
- A changed rule keeps its saved time, so which rule wins doesn't change.
