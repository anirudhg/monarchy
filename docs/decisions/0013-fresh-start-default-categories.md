# 0013. A trimmed default category list, and a fresh start

**Status:** Accepted (2026-12-11), product decision by the user (the "trimming the default
categories" doc).

## Context

The Monarch-based defaults had 15 categories and 70 sub-categories, many overlapping
(Mortgage and Rent, Dentist and Medical, a nine-row Business category). A long list makes
filing slower and AI less accurate. Few categories had been customized yet.

## Decision

- **The approved list** in `src/domain/defaultCategories.ts`: 15 categories, 52 sub-categories.
- **Four types**, shown as Income, Spending, Saving and Other: a new `saving` kind for the
  Savings category (College Savings (529), Retirement, Brokerage), and "Other" for Transfers
  (Account Transfer). Only Income is income, only Savings is saving, Transfers is neither,
  and everything else is spending.
- **A fresh start, not a merge (schema v7).** One update, per household: delete every
  category, sub-category and rule (user-made ones too), make every transaction uncategorized,
  and seed the new list. Transactions are otherwise untouched. It runs in the upgrade
  transaction, so a failure leaves the data exactly as it was.
- Retired keys (mortgage, rent, furniture-housewares, check, balance-adjustments and others)
  are never reused. Account Transfer keeps the `transfer` key.

**Update (2026-12-14, user feedback):** two built-in sub-categories added, 54 in all:
Savings › Cash & Cash Equivalents (high-yield savings, money market, CDs, Treasury bills) and
Housing › Home Maintenance (cleaners, lawn care, pest control; repairs and renovation stay in
Home Improvement). Schema v10 adds them, last in their category, to each household that
still has the category and has no sub-category of that name there. Not a fresh start: nothing
else changes.

## Consequences

- After the update, everything is uncategorized and there are no rules: filing starts again,
  with AI, rules and hand filing.
- No merge or rename logic to maintain.
- RSU Income ships now, in the default list, instead of in milestone 4.
