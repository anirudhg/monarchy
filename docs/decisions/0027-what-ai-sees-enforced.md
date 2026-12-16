# 0027. What AI sees, enforced on the way out

**Status:** Accepted (2026-12-16). From the security audit (finding F1, F6, F15); the user
approved the fixes, and chose to send payments between people as their kind only ("Zelle
payment"), without which way the money went.

## Context

The README promises AI never sees amounts, dates, raw bank descriptions or accounts
(decisions 0008, 0012). The request only ever held merchant names and bank categories, but a
merchant name is cleaned bank text, and cleanup is best effort. The audit showed names that
still carried an account's end ("…4321"), reference numbers, dates, amounts ("Fee 2.50") and the
names of people paid by Zelle, Venmo, wires and ACH. Every one of those rows was sent, and each
with its own reference was asked about separately.

## Decision

- **One check on the way out.** Every merchant name and example passes through `forAi`
  (`src/ai/redact.ts`) inside `buildCategorizeRequest`, whatever the caller did. It drops any
  word with a run of 3 or more digits, a date, an amount, or an account end (`XX1234`, `..12`,
  `#9`); cuts reference and person fields (`REF`, `TRN`, `ID:`, `BNF`, `IND NAME`, `DATE:`…);
  and caps the name at 60 characters. Bank categories go through it too.
- **Payments between people go as their kind only**: "Zelle payment", "Venmo", "Cash App",
  "Apple Cash", "Wire transfer" or "ACH transfer", never who was paid or which way. Transfers
  between your own accounts, deposits, ATM withdrawals and checks go cleaned like any name:
  they don't name a person.
- **No transfer sub-categories are offered**, so a crafted merchant name can't steer spending
  into Transfers, where it would vanish from reports (F15).
- **A request gives up** after 2 minutes, or 30 seconds without any of the reply arriving (F6),
  instead of leaving AI running for good.
- Ordinary names keep their short numbers: "7-Eleven", "24 Hour Fitness", "3M".

## Consequences

- What's sent only shrinks: the README's "What AI sees" says so, and adding to it still needs a
  decision record and sign-off.
- A merchant whose name is nothing but numbers isn't sent.
- With only the kind to go on, AI usually answers unsure for a payment between people; a rule
  (such as one for rent) files the regular ones.
