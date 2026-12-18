# 0017. Cash flow as a Sankey sized for a phone

**Status:** Accepted (2026-12-12), approved by the user in chat.

## Context

The user wanted a cash flow view like Monarch's Sankey: the whole picture in one chart, with
things easy to select and deselect. A standard Sankey reads left to right across several
columns, which gets cramped on a phone (CDC's guidance asks phone readers to turn sideways;
Monarch's help center lists its Sankey as web-only). Copilot's phone app uses stacked bars
instead. A Sankey also can't show a negative flow, such as spending more than came in.

## Decision

- **Three columns and one trunk:** money in on the left (income sub-categories, largest
  first); money out in the middle as **Taxes, Savings and Expenses**, then Left over; and
  Expenses flowing on into its categories on the right, largest first, as Monarch's "Category
  & Group" Sankey does (updated 2026-12-13, see below). Only the columns grow, and they grow
  downward, so the chart fits the width and scrolls the usual way. Boxes are sized by amount,
  with at least enough room for a two-line label. Middle labels sit over the bands, outlined
  in the background color; names past about 11 (middle) or 14 (right) letters end in "…",
  and the details card shows them in full.
- **What counts:** money in is income categories. Taxes is the built-in Taxes sub-category
  (found by its key, so a rename keeps it), netted, so a refund larger than what was paid is a
  minus box on the money-in side. Savings is money out under saving categories. Expenses is
  expense categories without taxes, plus transfers and uncategorized, netted in full as in the
  spending report (decision 0016) and shown like any other category. "Spent" is Expenses;
  "Kept" is (income − taxes − spent) / income. Your year shows them (decision 0020); Cash flow
  showed them above the chart until v0.65, when the user found the line cluttered.
- **Money out shows its share** on a third line under its amount: Taxes, Savings, Expenses and
  Left over, even beside the third column (since v0.65; beside the amount until v0.66, when it
  ran into the third column's boxes). Their boxes get room for three lines. A category in the
  third column keeps its share beside its amount, with nothing to its right.
- **Negative money out goes on the money-in side,** shown as a minus amount, because a Sankey
  can't draw a negative flow: an uncategorized deposit, or a tax refund larger than what was
  paid.
- **Overspending balances** with a "Deficit" box on the left (named "From savings" until
  2026-12-14, which didn't explain itself; budget Sankeys show the gap as a deficit).
- **Every expense category has its own box** (until 2026-12-14, past 7 the smallest folded
  into "Other"; the user wanted to see them all).
- **Shares:** an expense category's % is of expenses, as in the Spending report; every other
  box's is of all money in or out, and the card says which ("11% of expenses"). Since 2026-12-14;
  before, every box was a share of all money. Sankey charts use either the whole flow or the box
  a flow comes from as the base, and label it.
- **Tapping a box** highlights its flow (Expenses highlights its categories too), fades the other
  boxes and their names (since 2026-12-15, so a thin flow still stands out), and shows a
  card with its amount and share, and its transactions below the card under month headings
  (newest first, 10 at a time; a row opens the transaction sheet over the report, so you never
  leave it: user feedback, Dec 2026). Where it has more inside, "Split" on the right of the
  card's title shows a category's or Savings' sub-categories in place, and "Combine" on a
  sub-category puts them back (tap, then the card's action, as Power BI's and Birst's phone apps
  drill down, rather than small "+" targets; on the title line, as iOS section headers place
  their actions, so it doesn't read as part of the list). After Split, the boxes it split into
  stay highlighted and the rest darkens, and the card keeps the category, with Combine and all
  its transactions, until one of its boxes is tapped (user feedback, Dec 2026: it was hard to
  tell which boxes came from the split). While a box is picked, a tap anywhere on the chart,
  another box included, puts it down (user feedback, Dec 2026); before, tapping another box
  picked it. Savings splits as it's tapped, its parts picked together (user, Dec 2026), as
  it has few parts and nothing else to show. The card is scrolled into view with a plain page
  scroll that stops above the tab bar, not scrollIntoView, after a report of the iOS
  home-screen tab bar drifting.
  Accounts and categories are chosen with the same Filter sheet as the other screens.
- **Colors by job:** income, spending and savings each get one hue from the dataviz reference
  palette's first three slots (checked for color blindness and contrast on both themes);
  left over, from savings and the trunk are gray. Taxes is a lighter (dark theme) or darker
  (light theme) shade of the spending blue: no fourth hue passed the color-blindness check
  next to the other three, and taxes and spending are both money that leaves. Every box is
  labeled, so color is never the only cue (two light-theme hues are below 3:1 contrast on white, which the labels cover).
- **Drawn as plain SVG,** with no chart dependency.

## Updates 2026-12-13

- The user asked for money out grouped as taxes, savings and expenses, each breaking down into
  categories, as Monarch's "group" view and ProjectionLab's tax band do. Taxes withheld from a
  paycheck never appear in a bank statement, so Taxes shows only taxes paid directly
  (estimated payments, a balance due) until paychecks are broken down (milestone 5).
- Expenses' categories got a third column of their own, so the chart shows them without a tap.
- Uncategorized and transfers were briefly separate boxes marked "⚠"; the user chose to show
  them inside Expenses like any other category, and leave flagging to milestone 6.

## Consequences

- With little categorized, Uncategorized dominates the chart, on whichever side it nets to.
- A long category list makes the chart taller than the screen; it scrolls like the rest of
  the page.
- If the two-sided Sankey doesn't work on the phone in practice, the fallback is Copilot's
  pattern: stacked Income and Out bars over a ranked list.
