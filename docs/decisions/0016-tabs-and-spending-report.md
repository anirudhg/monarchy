# 0016. Four tabs, and what the spending report counts

**Status:** Accepted (2026-12-12), approved by the user in chat.

## Context

Reports needed a place in the tab bar, which already had five tabs (Home, Transactions,
Import, Categories, Settings). Apple's guidance is to use as few tabs as needed. Categories
is rarely visited, and Home was already a list of accounts with an Import button.

The first report is spending by category. It has to decide what counts as spending.

## Decision

- **Tabs: Accounts, Transactions, Reports, Settings.** Import is a page opened from Accounts;
  Categories and Rules are rows in Settings, each opening its own list (since 2026-12-15:
  before, one "Categories and rules" row opened Categories with a Rules button above the list,
  and the user wanted the two to work the same way). Pages open inside a tab with a back link and
  stack, keeping their state (and scroll position) underneath. **Each tab keeps its own
  stack,** as iOS tab bars and Android's multiple back stacks do: another tab shows where it
  was left, and tapping the tab you're on goes back to its top. Pages in other tabs stay
  open, hidden, so their work goes on (an import keeps reading while you look at another tab,
  as Apple's guidance says a tab should keep its place). The app never switches tabs for you,
  except to show what an import or an AI run just added.
- **Swipe right on a page to go back,** as on iOS (from anywhere on the page, as iOS 26
  allows, not only the edge). iOS gives home-screen web apps no swipe-back (WebKit bug
  152687), so the app has its own: the page follows the finger with the screen underneath
  showing as it was left; letting go past a third of the width, or flicking right, goes back,
  and otherwise it slides back. The finger's first move decides: to the right, at least as
  much as up or down (that move is often a pixel or two, as much down as across), or any move
  to the right from the left edge, and the touch is the swipe's, and the page doesn't scroll
  for the rest of it (iOS commits to scrolling on that first move, and React's touch listeners
  can't stop it, so the listeners are native); anything else scrolls as usual. Touches on sheets, text boxes
  and menus are theirs. With Reduce Motion on nothing slides.
- **Spending by category is a ranked list with a thin bar per row,** largest first, in one
  color. Spending is usually dominated by a few categories, which squeezes a donut's small
  slices; bars on one baseline compare more exactly, fit long names and scroll on a phone.
- **Spending means expense categories, uncategorized and transfers.** Income and savings are
  left out. Refunds count against their category, and a category refunded in full drops out.
  Uncategorized and transfers count in full, netted, and show like any other category: an
  uncategorized deposit is negative spending (a minus amount, no bar), and transfers that
  don't net to zero (one side not imported, or a payment filed wrong) show what's left. The
  total is net, so these move it.
- **A month or a year at a time,** stepped with ‹ and ›. Spending and Cash flow each keep
  their own choice, starting on Month and Year, and show the same time when you switch
  between them. The report's filter has accounts
  and categories but no dates. Tapping any row (a category, a sub-category or
  Uncategorized) lists its transactions for that period right under it, one list at a time, and
  tapping it again closes it; the arrow on a category opens its sub-categories under it. Since
  2026-12-15, as in Cash flow and Trends; before, a row opened its transactions as a page, and
  the user didn't want to leave the report.
- **Tapping an account** on the Accounts tab opens its transactions as a page in Accounts.
- **A page of transactions** is the Transactions list with its own filter and sort, starting
  from what was tapped; the Transactions tab's filter is left alone. Edits there reload the
  screen underneath, so going back shows them (Baymard: back returns to the list as it was
  left).

**Update (2026-12-18, v0.73, the user's order):** the reports run Cash flow, Recurring,
Spending, Trends, and Reports opens on Cash flow, for the year as before; Spending, now third,
still starts on this month. A saved view still opens each report as saved.

**Update (2026-12-18):** each report now has its own filter, with tags, saved with Save
(decision 0031).

**Update (2026-12-15):** for one release Reports opened on Your year (decision 0020); the user
then had it removed, and Reports opens on this month's Spending again.

**Updates (2026-12-12, user feedback):** at first, tapping a category opened a separate view of
its sub-categories. Rows now open their transactions, and sub-categories open in place. At
first, uncategorized money in and transfers were left out; the user wanted them exposed, so
they count in full. For a day they were marked "⚠ Check this"; the user then chose to show
them like any other category and leave flagging to milestone 6's gentle flags (2026-12-13).
At first, a tapped row switched to the Transactions tab and replaced its filter; going back
meant finding the report again, so transactions now open in the tab you're in (2026-12-13).
At first, only the tab showing kept its pages open, so leaving an import started it over;
and one Month/Year choice was shared by both reports (2026-12-13).

## Consequences

- Until card payments are filed under Transfers and both sides are imported, they show up as
  uncategorized or transfers. That's intended: the numbers show what's left to file.
- Month exclusion and one-off tagging (milestone 4) will change what's counted later.
