# 0017. Cash flow as a Sankey sized for a phone

**Status:** Accepted (2026-12-12), approved by the user in chat.

## Context

The user wanted a cash flow view like Monarch's Sankey: the whole picture in one chart, with
things easy to select and deselect. A standard Sankey reads left to right across several
columns, which gets cramped on a phone (CDC's guidance asks phone readers to turn sideways;
Monarch's help center lists its Sankey as web-only). Copilot's phone app uses stacked bars
instead. A Sankey also can't show a negative flow, such as spending more than came in.

## Decision

- **Two sides and one trunk:** money in on the left (income sub-categories, largest first),
  money out on the right, grouped as **Taxes, Savings and Expenses** (updated 2026-12-13, see
  below), then Left over.
  Only the right side grows, and it grows downward, so the chart fits the width and scrolls
  the usual way. Boxes are sized by amount, with at least enough room for a two-line label.
- **What counts:** money in is income categories. Taxes is the built-in Taxes sub-category
  (found by its key, so a rename keeps it), netted, so a refund larger than what was paid is a
  minus box on the money-in side. Savings is money out under saving categories. Expenses is
  expense categories without taxes. Transfers and uncategorized are netted in full, as in the
  spending report (decision 0016), and are their own boxes, never inside Expenses. "Spent" is
  expenses, transfers and uncategorized; "Kept" is (income − taxes − spent) / income.
- **Anomalies show, marked "⚠".** A Sankey can't draw a negative flow, so negative spending
  (such as an uncategorized deposit) is a box on the money-in side, shown as a minus amount.
  Transfers that don't net to zero are a box on the money-out side. Neither is ever folded
  into "Other".
- **Overspending balances** with a "From savings" box on the left.
- **Past 7 expense categories,** the smallest fold into "Other".
- **Tapping a box** highlights its flow and shows its amount and share, with See transactions
  and, where it has more inside, a split button: Expenses splits into categories, and a
  category, Savings or Transfers into sub-categories. Splits show in place until put back
  together, one level at a time (tap, then a button in the details card, as Power BI's and
  Birst's phone apps drill down, rather than small "+" targets).
  Accounts and categories are chosen with the same Filter sheet as the other screens.
- **Colors by job:** income, spending and savings each get one hue from the dataviz reference
  palette's first three slots (checked for color blindness and contrast on both themes);
  left over, from savings and the trunk are gray. Taxes is a lighter (dark theme) or darker
  (light theme) shade of the spending blue: no fourth hue passed the color-blindness check
  next to the other three, and taxes and spending are both money that leaves. Every box is labeled, so color is never the
  only cue (two light-theme hues are below 3:1 contrast on white, which the labels cover).
- **Drawn as plain SVG,** with no chart dependency.

## Update 2026-12-13: Taxes, Savings, Expenses

The user asked for money out grouped as taxes, savings and expenses, each breaking down into
categories, as Monarch's "group" view and ProjectionLab's tax band do. Taxes taken out of a
paycheck before it's paid never appear in a bank statement, so Taxes shows only taxes paid
directly (estimated payments, a balance due) until paychecks are broken down (milestone 5).

## Consequences

- With little categorized, Uncategorized dominates the chart, on whichever side it nets to.
- If the two-sided Sankey doesn't work on the phone in practice, the fallback is Copilot's
  pattern: stacked Income and Out bars over a ranked list.
