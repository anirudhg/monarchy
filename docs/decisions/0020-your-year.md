# 0020. Your year: the year at a glance, first in Reports

**Status:** Withdrawn (2026-12-15). Shipped in v0.40.0 and removed in v0.42.0: on using it, the
user found it of little value as a page. Reports opens on Spending again (decision 0016).

Was: accepted (2026-12-15), approved by the user in chat, changing the report Reports opens on.

## Context

The spec lists **Your year** first among the MVP reports: the calm, big-picture view, compared
only with your own past (R3, R4). Spending, Cash flow and Trends each answer one question about
one period. Nothing answered "how was my year?" in a single screen. A year-in-review screen
usually leads with a few totals and one comparison, and keeps the detail a tap away.

## Decision

- **A fourth report, Your year, first in the switcher:** Your year, Spending, Cash flow,
  Trends. **Reports opens on it.** Before, it opened on this month's Spending (0016); the user
  chose this on 2026-12-15.
- **Time:** a calendar year stepped with ‹ ›, or **Last 12 months**, one tap away in a Year /
  Last 12 months switch. Last 12 months always ends with this month, so ‹ › hide.
- **At the top: In, Taxes (when there are any), Spent and Kept,** counted exactly as Cash flow
  counts them, so the two reports agree.
- **Then a grouped list of values:**
  - **Spent per month:** spending averaged over finished months with anything in them, as the
    Trends average is, so a month in progress or not yet imported doesn't pull it down.
  - **Compared with 2025** (or **with a year ago** for the last 12 months): the same average for
    the 12 months before. Within 5% reads "About the same"; otherwise "8% more" or "8% less".
    Shown only when the months before have something to compare with.
  - **Not imported yet:** the months so far with no transactions, as runs ("Jan–Oct, Dec"),
    shown only when there are some, so a low total explains itself without a note.
- **No category list, no red or green and no helper text.** The detail is in the other reports.
- The report's filter (accounts and categories) applies, as in the others.

## Consequences

- Tests that open Reports and expect Spending now tap Spending first.
- Four segments must fit an iPhone's width; `e2e/ios.spec.ts` checks it.
- The pure logic is `src/domain/yearSummary.ts`.
