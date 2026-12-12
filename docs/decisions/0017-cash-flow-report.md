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
  money out on the right (spending categories largest first, then Savings, then Left over).
  Only the right side grows, and it grows downward, so the chart fits the width and scrolls
  the usual way. Boxes are sized by amount, with at least enough room for a two-line label.
- **What counts:** money in is income categories; spending matches the spending report
  (decision 0016), with uncategorized and transfers netted in full; savings is money out under
  saving categories. "Kept" is (income − spending) / income.
- **Anomalies show, marked "⚠".** A Sankey can't draw a negative flow, so negative spending
  (such as an uncategorized deposit) is a box on the money-in side, shown as a minus amount.
  Transfers that don't net to zero are a box on the money-out side. Neither is ever folded
  into "Other".
- **Overspending balances** with a "From savings" box on the left.
- **Past 7 spending categories,** the smallest fold into "Other".
- **Tapping a box** highlights its flow and shows its amount and share, with See transactions,
  and for a category, Split into sub-categories (shown in place until put back together).
  Accounts and categories are chosen with the same Filter sheet as the other screens.
- **Colors by job:** income, spending and savings each get one hue from the dataviz reference
  palette's first three slots (checked for color blindness and contrast on both themes);
  left over, from savings and the trunk are gray. Every box is labeled, so color is never the
  only cue (two light-theme hues are below 3:1 contrast on white, which the labels cover).
- **Drawn as plain SVG,** with no chart dependency.

## Consequences

- With little categorized, Uncategorized dominates the chart, on whichever side it nets to.
- If the two-sided Sankey doesn't work on the phone in practice, the fallback is Copilot's
  pattern: stacked Income and Out bars over a ranked list.
