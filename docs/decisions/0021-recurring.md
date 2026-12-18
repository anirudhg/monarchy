# 0021. Recurring: subscriptions and bills, found in your transactions

**Status:** Accepted (2026-12-15), approved by the user in chat after seeing mocks. Revised the
same day (v2, below) after the user used it: subscriptions and bills became categories.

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

## Revision (v2, 2026-12-15)

The user's feedback on v1: some subscriptions they expected were missing, some bills and
subscriptions looked switched, Bills had no total, Yearly read as a third kind when it's really
how often, and Next 30 days should look different from the rest, with everything collapsible.
This reverses parts of the decision above:

- **Categories, not subscriptions and bills.** Each recurring charge goes under the category of
  its latest charge (a credit card fee, charity or cloud storage lands where you filed it), in the
  categories' order, then Uncategorized, then Stopped. The bill/subscription split is gone.
- **No Yearly group.** How often is a filter instead: **All, Monthly, Yearly, Other** (weekly and
  every 2 weeks), under Next 30 days, narrowing the category sections only.
- **Every section has a total**: its count and its yearly total. Next 30 days shows what's due.
- **Next 30 days is an agenda card**: each charge due, by date, with the date on the left; a
  weekly one shows each week.
- **Every section collapses** from its heading. Next 30 days starts open, the rest closed; which
  are open is kept while you move around the app.
- **Rows show the account** a charge comes from; details list every account it used.
- **Finding more:** an occasional missed or late charge is allowed (a gap twice or three times
  as long, up to one in four), and at a merchant that bills several amounts, each amount with 3
  or more charges is found on its own, answered on its own (key `merchant#cents`).
- **Missing one?** under the sections: pick a merchant and the phone says why it isn't listed
  (too few charges, uneven gaps with the days between, several amounts with how often each, or you
  said not recurring), with its charges, and **Make recurring** where it has 3 or more charges.
  A merchant you make recurring is listed with a looser schedule. This lets you debug without
  sharing any transaction.

## Revision (v3, 2026-12-15)

The user found a mortgage shown as stopped after its payment went from $3,600 to $3,678, and
Amazon and Apple each billing several subscriptions shown as one. This adds to v2:

- **A new price joins the old one.** At a merchant whose charges don't all keep one schedule
  (a mortgage with an extra payment, say), an amount that stops and another that starts about one
  charge later, on the same schedule, are one recurring charge with a new price ("was $3,600
  until Nov"). The price may change more than once (rent or a mortgage going up each year), as
  long as each price held for three charges or more before the next; one change is always allowed.
- **Amounts within 1% are the same amount** when a merchant's charges are split by amount, so a
  cent of tax rounding doesn't split one subscription in two.
- **Two or more subscriptions at one merchant are each their own**, even when their charges
  together look like another schedule (two monthly ones half a month apart aren't every 2 weeks).
- **A yearly one at a busy merchant** (Prime among other Amazon purchases): two charges of about
  the same amount a year apart are asked about, as two yearly charges anywhere are.
- **A name for each** of several at one merchant, in its details ("iCloud"), shown as
  "Apple · iCloud". Naming one says it's recurring. Kept with the answer
  (`recurringAnswers.name`, no schema change).
- **Missing one? checks each amount** at such a merchant: In Recurring, Waiting for you,
  Stopped, Not recurring or Not found, with how often and how many charges, and Make recurring on
  any it can find a schedule for. It says when one stopped, and when.

## Revision (v4, 2026-12-15): paid back by a card

Some charges are paid back by a card's statement credit. A credit pays a charge back when it's
money in on the same account, from 2 days before the charge to 10 after, for the same amount
(within 1%), or for less from the same merchant; each credit pays back one charge. The row
says "reimbursed" (or "$10.00 back" for part), its yearly cost and the totals are net of it,
and its details show **Paid back** and list the credits with its charges. Whether it's paid back
goes by the latest charge whose credit could have come by what's been imported. Spending was
already net when the credit is filed under the same sub-category. Tags wait until the user has
tried this (user, Dec 2026).

## Revision (v5, 2026-12-16): one line, always the same parts

The user found the line under each name inconsistent (sometimes the yearly cost, sometimes the
next date, a range, an earlier price or what's paid back). Every row's line is now **how often
· account · yearly cost**, net of what's paid back, then "reimbursed" or "part reimbursed" when a
card pays it back. A stopped one shows when it was last charged in place of the yearly cost. The
next date, the range of an amount that varies and an earlier price ("was $17 until Feb 2026")
moved to its details (Next, Range, Price). A credit within 1% of a charge pays it back in full.

Then (user, 2026-12-16): "reimbursed" or "part reimbursed" moved from the end of the line to a
label next to the name, so it's seen at once, in the sections and in Next 30 days. The line is
just how often · account · yearly cost. Totals were already net of what's paid back; the Next 30
days total is what will be charged.

## Revision (v6, 2026-12-18): paid back only when it repeats

Credits still match by amount on the same card, since a card's credit rarely has the merchant's
name (Amex's "Platinum Digital Entertainment Credit" pays back Hulu). But a charge is paid back
only when credits paid its latest two charges, or its second and third newest (the latest's may
not have come yet). Money in that happens to match one charge, such as another purchase
refunded at a similar price, doesn't count, and is left for other charges. What's paid back is
what the newer of those two got. This replaces "goes by the latest charge whose credit could have
come" (user's rule, after one such refund marked a charge reimbursed and one missed credit
unmarked another).

## Revision (v7, 2026-12-18): prices settle, bills vary, credits in full

- **A price settles once the last two charges match** (within 1%), however it varied before: the
  amount is that price, not "about" an average, and the details say what it was before. For a
  bill (its latest charge filed under Bills & Utilities, found by the category's key) the last
  three must match, and its price only settles that way (user's rules).
- **Bills vary by nature**, so a bill that swings more than double over the year (power in winter
  and summer) is listed without asking, at about its average with its range. Its schedule also
  holds through extra charges, such as a second bill one month: one in four at most is set aside,
  and isn't part of it.
- **A schedule can start again after a long break** (over four months): charges that keep no
  schedule as a whole are tried from the last such gap on, three at least. A power bill had been
  missed this way, with "Several amounts, each checked on its own.": one charge a year before
  the rest broke its monthly schedule.
- **Paid in full by the two charges that decide** (the latest two, or the second and third
  newest) is reimbursed, net $0, even when the amount is an average after an old price. Otherwise
  what's paid back is the newer one's credit ("part reimbursed").
- Unit tests in `src/domain/recurring.test.ts` cover every credit case discussed: the window, 1%,
  names unlike the merchant, two credits the same day, part from the same merchant, another card,
  each credit once, the two that decide, a one-off match left for others, yearly, an average paid
  in full, and part by the newer one.

## Revision (v8, 2026-12-18): every total after credits

- **Next 30 days totals what you pay after credits**, as Per month and Per year do: a reimbursed
  charge adds $0 and a part reimbursed one adds what's left (the user's rule: all totals account
  for reimbursement). Its rows still show the charge, marked reimbursed. Until v0.72 it added the
  full charges.
- Per month and Next 30 days still differ by design: Per month is a twelfth of a year's charges,
  so a yearly one adds a twelfth each month, while Next 30 days adds only what's due in it.
