# 0011. Rules: how transactions get and change categories

**Status:** Accepted (2026-12-11)

## Context

Most transactions repeat (the same coffee shop, the same rent). Filing each by hand doesn't scale,
but anything that changes categories on its own erodes trust. The design was worked out on a
flowchart page in chat, with these goals: nothing changes behind your back, and the interface stays
simple.

## Decision

1. **Import runs once per new transaction:** your rules, then AI if on, then the bank's category
   (a fixed table inside the app, never shown), else uncategorized. Existing transactions are never
   re-filed by an import.
2. **A rule** matches the cleaned merchant with contains, starts with or ends with (ignoring case
   and extra spaces), plus an optional amount and date range. The amount is by size, ignoring sign, and the form
   offers is, between, more than and less than (since v0.14; a rule made from a transaction starts
   on "is" with its amount). All four save as the same inclusive lowest and highest amount: amounts
   are whole cents, so "more than $100" is exactly "at least $100.01". Since v0.33 a rule can
   also match only money in or only money out, so a refund can be filed apart from the charge.
   Since v0.36 that's a Money field like the others, with In or out, In and Out (older rules are
   In or out); it was 3 buttons before (decision 0019). The
   merchant cleanup already drops card and account numbers ("Payment to Chase Card Ending in"). The
   engine can also match the bank's description, but the app doesn't offer it or show the
   description for now; it comes back if the merchant misses real cases. There are no default rules
   and no built-in card-payment detection: the app only suggests rules.
3. **Newest wins:** when two rules match, the most recently saved wins; saving an edit makes a rule
   the newest. Before saving, the summary warns when past matches also fit another rule that would
   file them differently, with a count per rule.
4. **Saving a rule** shows how many past transactions match (excluding ones already in its
   category) and how many of those you filed by hand, and offers: all, all but hand-filed, or none.
   Only "all" or "none" when nothing was filed by hand.
5. **Editing a rule** compares its old and new versions. Transactions store how they were filed
   (`categorySource`) but not which rule filed them; the old version's matches still in its
   category count as its own. Its own that still match move only if the category changed (you
   confirm); its own that no longer match keep their category by default, or are re-filed through
   the other rules; new matches get the same choice as a new rule.
6. **Deleting a rule** moves nothing. Deleting a sub-category points its rules at the one you move
   its transactions to, or deletes them.
7. **Bank category and AI** only fill uncategorized transactions. AI decides first; the bank's
   category, through a fixed table of clear matches (`src/domain/bankCategories.ts`), fills where
   AI won't: AI is off, it was unsure, or the name can't be sent to it (addendum below).
8. **Account Transfer** is the one sub-category for moves between your own accounts (card payments
   included), so it nets to about zero. It replaced Transfer and Credit Card Payment (schema v4).

## Consequences

- No rule id on transactions means no bookkeeping when rules change, but a transaction you filed by
  hand into the same category as a rule counts as that rule's own on edit.
- Until you make a card-payment rule, card payments arrive uncategorized (or via AI or the bank).
- The choices on save and edit add UI; an on-device usage log counts which ones are used, and the
  backlog has an item to drop "all but hand-filed" if it's rarely picked, and to revisit "newest
  wins" after real use.

## Addendum (2026-12-15): rules can rename

A rule can also give what it matches a merchant name (**Rename to**, optional), so one
merchant's charges can be told apart: Uber at $9.99 becomes Uber One, and Recurring finds it on
its own. The name goes on every transaction the rule matches, whoever filed it, at import, when
the rule is saved, and after merchant names are cleaned up again. Editing the name away or
deleting the rule puts back the cleaned-up name (or another renaming rule's). When two rules
rename the same transaction, the newest wins; a rule that only files doesn't stop another from
renaming. A renaming rule keeps matching what it renamed. Rules list shows "· named …".

## Addendum (2026-12-18): the rule offer is a card in the transaction's sheet

"Make a rule from this?" is still asked every time you categorize a transaction by hand, but as a
card under its category in the transaction's sheet, which stays open, rather than a sheet of its
own that closed it (user feedback: after picking a category there was no way back to its tags).
Make a rule opens the rule sheet and comes back to the transaction once saved or closed, showing
anything the rule changed on it (a new name, tags); Not now hides the card. It follows the iOS
pattern of editing in place without leaving for a separate screen
([Apple, Pickers](https://developer.apple.com/design/human-interface-guidelines/pickers)), and
Monarch's, where edits save as you go and the rule offer comes alongside
([Monarch help](https://help.monarch.com/hc/en-us/articles/360048393532)).

## Addendum (2026-12-18): the bank's category fills where AI won't

This replaces item 7's earlier "with AI on, AI decides instead" (user decision, after a Chase
"Travel" charge stayed uncategorized with AI on). Rules still come first, and AI still decides
first; the bank's category then fills, through the same table of clear matches, whatever AI is
unsure of or can't be asked about (a name with nothing left to send), and everything while AI is
off. A transaction AI hasn't been asked about yet waits for it. These are marked as the bank's
(`categorySource: 'bank'`), so they aren't AI's examples, and the AI banner counts them as
"N more from your bank’s categories." Schema v15 did this once for what was already stored and
uncategorized. In the rule sheet, Categorize as is now a box with its label inside, like Tags,
that opens the category picker with search; "Don’t categorize" stays a choice.
