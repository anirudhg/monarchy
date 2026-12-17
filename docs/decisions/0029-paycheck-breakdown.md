# 0029. Paycheck breakdown: a step-by-step set-up, fixed totals and check-ins

**Status:** Accepted (2026-12-17), revised the same day. Agreed with the user in chat. Changes
requirement D6 for the shares withheld for taxes. The first version (v0.58.0: free deduction
lines, each with its own category, and share vests typed from vest stubs) was replaced after the
user found it hard to use: not offered at the right moment, no walkthrough, unclear whether to
use 1 paycheck or the year to date, too many categories to pick from, and too many rows to type.

## Context

Reports counted a paycheck as its deposit, so income was take-home pay and the taxes, 401(k) and
premiums taken out before it never showed. Spec v1.2 (P1–P4) asks for gross pay in and each
deduction out, typed once from a pay stub, with a year-to-date check-in to keep the year exact.
The app never calculates tax.

The user's stub (Workday style) adds vested shares to gross pay as Restrictive and takes them back
out as an offset, with the tax on them inside the regular tax lines. The user wants shares counted
as income only once sold, because vested shares can't always be sold.

Patterns followed:

- One question per page, with a check-your-answers page at the end: GOV.UK
  ([question pages](https://design-system.service.gov.uk/patterns/question-pages/),
  [one thing per page](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/)) and
  NN/g ([wizards](https://www.nngroup.com/articles/wizards/)) for a task done rarely, in order.
- Adding amounts up as they're typed, like YNAB's calculator
  ([YNAB](https://support.ynab.com/en_us/using-the-calculator-an-overview-Sy52riYRc.md)).
- A paycheck split whose total is the deposit, as Quicken Simplifi does
  ([Simplifi](https://support.simplifi.quicken.com/en/articles/5983781-how-to-track-pre-deposit-paycheck-deductions)).

## Decision

- **Offered where it matters:** after every import while a deposit looks like a paycheck (in
  Paychecks, or saying payroll) and nothing is set up; on Cash flow until set up, where Not now
  hides it until the app is reopened; and on such a deposit's sheet. Settings → Paychecks is for
  changes.
- **Set-up, a page per step:** how it works (1 regular stub, this period's column, done once,
  check in every few months), the deposit and employer, gross pay, Taxes, 401(k), HSA, ESPP, then
  a review. Each step is its own page, so back and swipe back go a step back. Each total is
  typed as the stub's lines, added up as they go; ESPP can subtract a refund. A step can be left
  empty. Amounts fill from the right (decision 0030). On the review, each row goes back to its
  step, like GOV.UK's [check answers](https://design-system.service.gov.uk/patterns/check-answers);
  when the totals are more than gross pay less take home, a card at the top says so in the
  user's numbers, and there's no Save until it's fixed.
- **Fixed totals, fixed categories:** Taxes → Taxes; 401(k) → Retirement; HSA → Health Savings, a
  new sub-category under Savings; ESPP → Equity (its own line, apart from RSUs); and Benefits, the
  rest of gross pay less take home (premiums, life insurance, FSA), → Insurance. Take home is
  the deposit. **RSU Income is renamed Equity** (schema v13 renames it where it still has the old
  name). Equity that comes out negative in a period (ESPP with no sale) shows on Cash flow's
  money-out side.
- **Reports:** each paycheck counts as gross pay (in the deposit's own category, or Paychecks if
  it has none) and its totals, on the deposit's date and account. Gross pay is the deposit plus
  the totals, so small differences go into gross pay and cash always matches the bank. Spending,
  Cash flow and Trends use this; Transactions, Accounts and Recurring show deposits as imported.
- **Update note:** a deposit more than 1% off take home (the user's choice) shows "$X more/less
  than your usual paycheck" on its sheet and on the paycheck's page, with Update paycheck, which
  runs the same steps from that deposit, filled in. An update applies from that paycheck's date.
- **Check-in, the same steps from the year-to-date column:** stub date, Taxes, 401(k), HSA, ESPP,
  then the share line (like Restrictive) and its offset. Share income less its offset is taxes
  paid in shares: they count at the check-in as Equity and Taxes of the same amount (changes
  D6), and come out of the stub's taxes before comparing. The review shows what changes. Each
  difference is spread over the paychecks since the last check-in that year (since January 1
  for the first), in cents, the earliest taking any odd cent. No vest stubs are needed.
- **FSA** is a cost (in Benefits): the money is spent each year. **HSA** is saving, in Health
  Savings, so money taken out of it later can count as income.
- Nothing here is ever sent to AI. Stored in the `paychecks` store (schema v12), one record per
  employer with its versions and check-ins, scoped by household. Schema v13 converts v0.58.0's
  records to totals by each line's category (Brokerage lines as ESPP) and drops their share
  vests and check-ins.

## Consequences

- Income in reports is gross pay, so the savings rate counts taxes and 401(k) properly.
- If a checking statement is missing, a check-in can't see that paycheck, and the difference
  lands on the ones it can see.
- Taxes paid in shares show only once a check-in reads them, not on the vest date.
- Deleting Taxes, Retirement, Health Savings, Equity or Insurance leaves that total uncategorized.
