# 0018. Trends: a year of spending, month by month

**Status:** Accepted (2026-12-13), approved by the user in chat.

## Context

Spending and Cash flow show one month or one year at a time. Neither answers "is this month
normal?" or "is dining going up?". Other apps answer it with month-over-month bars: Monarch's
Trend Bars on its Spending tab (by category, group or merchant), Copilot's month-over-month
category breakdowns with categories ranked under the chart, and YNAB's Spending Trends.
Apple's chart guidelines recommend bars from a zero baseline for comparing amounts, and show
an average as a line over the chart.

## Decision

- **A third report, Trends,** next to Spending and Cash flow. It always shows a year, so the
  Month/Year switch hides and ‹ › move a year at a time.
- **Bars:** one per month, January to December, from zero, in the spending color, with a few
  hairline gridlines and short amounts ($1K) on the left. A month below zero (an uncategorized
  deposit, before it's filed) has no bar. Months are counted as in the Spending report.
- **Average:** a dashed line marked "Avg", with its amount at the top as "Per month". It leaves
  out months with nothing in them (before the first import, or ahead) and the month in
  progress, so neither pulls it down; this is how Monarch fixed its own average. A month
  with only money in counts as nothing spent.
- **Following a category:** the year's categories are listed under the chart, largest first,
  after "All spending". Tapping one switches the bars, totals and average to it, the
  header names it, and its transactions are listed under it (for the month tapped, or the year),
  as in Cash flow and Spending. Tapping it again closes the list and follows everything. A
  category's arrow opens its sub-categories under it, as in Spending, and a sub-category can be
  followed the same way (since 2026-12-15). The
  Filter sheet still applies, as in the other reports.
- **A month:** tap a bar and the page shows that month: its amount above the bar, the first
  total named for it ("Spent · Dec 2026", or the followed category), and the category list below
  for that month alone. A followed category with nothing in that month stays in the list at $0.
  Tap the bar again for the whole year. Since 2026-12-14; before, a card under the chart opened
  the month's Spending report as a page, and the user didn't want to leave Trends. Copilot's
  Categories tab works the same way: picking a month resets the category bars to it.

## Consequences

- One bar color, so no legend; every bar is a button named with its month and amount for
  screen readers.
- Only a calendar year for now. A rolling 12 months, merchants, and comparing years can come
  later if wanted.
