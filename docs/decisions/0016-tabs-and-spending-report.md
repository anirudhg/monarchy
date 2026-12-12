# 0016. Four tabs, and what the spending report counts

**Status:** Accepted (2026-12-12), approved by the user in chat.

## Context

Reports needed a place in the tab bar, which already had five tabs (Home, Transactions,
Import, Categories, Settings). Apple's guidance is to use as few tabs as needed. Categories
is rarely visited, and Home was already a list of accounts with an Import button.

The first report is spending by category. It has to decide what counts as spending.

## Decision

- **Tabs: Accounts, Transactions, Reports, Settings.** Import is a page opened from Accounts;
  Categories and rules is a row in Settings. Pages open over a tab with a back link and
  stack, keeping their state underneath.
- **Spending by category is a ranked list with a thin bar per row,** largest first, in one
  color. Spending is usually dominated by a few categories, which squeezes a donut's small
  slices; bars on one baseline compare more exactly, fit long names and scroll on a phone.
- **Spending means expense categories.** Income, transfers and savings are left out.
  Refunds count against their category, and a category refunded in full drops out.
  Uncategorized counts only money going out, since it mixes in income and payments.
- **A month or a year at a time,** stepped with ‹ and ›; the report's filter has accounts
  and categories but no dates. Tapping any row (a category, a sub-category or
  Uncategorized) opens Transactions filtered to it for that period; the arrow on a category
  opens its sub-categories under it.
- **Tapping an account** on the Accounts tab opens Transactions filtered to that account.

**Update (2026-12-12, user feedback):** at first, tapping a category opened a separate view of
its sub-categories. Rows now open their transactions, and sub-categories open in place.

## Consequences

- Uncategorized outflows can include card payments from a checking account until they're
  filed under Transfers.
- Month exclusion and one-off tagging (milestone 4) will change what's counted later.
