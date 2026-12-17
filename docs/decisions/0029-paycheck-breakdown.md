# 0029. Paycheck breakdown: templates, share vests and check-ins

**Status:** Accepted (2026-12-17). Agreed with the user in chat. Changes requirement D6 for the
shares withheld for taxes at a vest.

## Context

Reports counted a paycheck as its deposit, so income was take-home pay and the taxes, 401(k) and
premiums taken out before it never showed. Spec v1.2 (P1–P4) asks for gross pay in and each
deduction out, from a template typed once from a pay stub, with a year-to-date check-in to keep
the year exact. The app never calculates tax.

The user's stub (Workday style) adds vested shares to gross pay and takes them back out as an
offset, with the tax on them inside the regular tax lines. The user wants shares counted as income
only once sold, because vested shares can't always be sold.

Mobile money apps do this as a split transaction: Quicken Simplifi's paycheck split uses the net
deposit as the total, gross pay as a positive line and each deduction as a line, until "Left to
split" reaches $0.00 ([Simplifi](https://support.simplifi.quicken.com/en/articles/5983781-how-to-track-pre-deposit-paycheck-deductions),
[paycheck series](https://info.quicken.com/sim/setting-up-a-paycheck-series-with-splits)); YNAB shows
a running "Remaining" amount ([YNAB](https://support.ynab.com/en_us/split-transactions-a-guide-SJLEKwY0q.md)).

## Decision

- **Template:** Settings → Paychecks. Pick a deposit, then type gross pay and each deduction as
  positive numbers (a refund is negative). "Left to match" shows the deposit minus gross pay plus
  deductions; Save needs it within 1% of the deposit. Each deduction's category is guessed from its
  name (taxes; 401(k) and HSA as Retirement; ESPP as Brokerage; premiums and FSA as Medical or
  Insurance; else Miscellaneous) and can be changed. Deposits from the same merchant (money in)
  are that employer's paychecks.
- **Reports:** each paycheck counts as gross pay (in the deposit's own category) and its
  deductions, on the deposit's date and account. The deductions are the template's, the same every
  paycheck; gross pay is the deposit plus the deductions, so small differences go into gross pay
  and cash always matches the bank. Spending, Cash flow and Trends use this; Transactions, Accounts
  and Recurring show the deposits as imported. A deduction's row in a report opens the deposit.
- **Update note:** a deposit more than 1% off the template's take home (the user's choice) shows
  "$X more/less than your template" on its sheet and on the paycheck's page, with Update template.
  An update is a new version from that paycheck's date; earlier paychecks keep the version before.
  The first version also covers paychecks before it.
- **Share vests (changes D6):** shares withheld for taxes count at the vest, as RSU Income and
  Taxes of the same amount, adding up to $0; the user types the vest stub's tax lines. Shares
  kept count as income when sold, as before.
- **FSA** is a cost (Medical): the money is spent each year, and FSA card spending never reaches
  a bank statement. **HSA** is saving, like 401(k).
- **Check-in:** the user types each deduction's year-to-date total from the latest stub. The
  difference from what's recorded (template, earlier check-ins and share vests) is spread over the
  paychecks since the last check-in that year (since January 1 for the first), in cents, the
  earliest taking any odd cent (the user chose spreading over putting it all on the latest).
- Nothing here is ever sent to AI. Stored in a new `paychecks` store (schema v12), one record per
  template holding its versions, vests and check-ins, scoped by household.

## Consequences

- Income in reports is gross pay, so the savings rate counts taxes and 401(k) properly.
- If a checking statement is missing, a check-in can't see that paycheck, and the difference
  lands on the ones it can see.
- A vest left out makes a check-in put its taxes on the regular paychecks.
- Deleting a sub-category moves the deductions in it, like its transactions.
