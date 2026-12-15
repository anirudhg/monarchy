# 0021. Recurring: subscriptions and bills, found in your transactions

**Status:** Accepted (2026-12-15), approved by the user in chat after seeing mocks.

## Context

The spec lists **Recurring and subscriptions** among the MVP reports. Other apps lead with
what's coming up and find recurring charges from transactions: Monarch's Recurring list splits
upcoming from complete and scans new transactions for recurring merchants; Copilot's
Recurrings tab shows this month's paid and left-to-pay, less frequent ones separately, and
matches on the part of a merchant's name that stays the same; Rocket Money alerts on price
increases. This app has no notifications and no nagging (R5), no red or green (R3), and works
from imported statements, not a live feed.

## Decision

- **A fourth report, Recurring,** after Trends. It has no period: it's what charges now.
- **Found from transactions:** money out from one merchant (by merchant key) whose charges are
  all a week, two weeks, a month or a year apart, a few days either way. Where a merchant also
  has other charges, the ones at its most common amount are tried, so a subscription shows
  among one-off purchases.
- **Subscription or bill:** a bill's amount varies, or it's filed under Housing, Bills &
  Utilities or Insurance; anything else is a subscription. A steady amount allows one price
  change, shown as "was $17 until Sep". A varying one shows as "about $88" (the average over
  its last 12 months) with its range.
- **Listed straight away:** three or more charges, steady or a bill. **Asked once** in a card at
  the top ("2 more look recurring", Recurring / Not recurring): two charges, or amounts that
  swing to more than double. Your answer is kept per household and merchant (schema v11,
  `recurringAnswers`), and follows a merchant's new name when names are cleaned up. **Not
  recurring** on a row's details takes it off for good.
- **Groups:** Next 30 days (by date), Subscriptions (with their yearly total), Bills, Yearly,
  and Stopped. At the top, Per month and Per year for what hasn't stopped.
- **Stopped:** its next charge is well past due (a week for weekly, 10 days for monthly, 30 for
  yearly), going by the latest transaction imported, so statements not imported yet don't
  stop anything.
- **Tapping a row** shows its details right under it (every, since, this year, category, Not
  recurring) and its charges, as the other reports list transactions in place.
- The report's Filter (accounts, categories) applies.

## Consequences

- Detection is pure (`src/domain/recurring.ts`); `merchantKey` moved to `src/domain` so the
  domain can use it, and `src/ai` re-exports it.
- No reminders or alerts; a price change is a quiet line on the row.
