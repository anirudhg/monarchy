# 0033. Selecting transactions to categorize or tag them together

**Status:** Accepted (2026-12-18). The user's choices: select several transactions to set their
category or tags at once, on every list of transactions.

## Context

Categorizing or tagging one transaction at a time is slow after a trip or a month of kids'
costs. Monarch's phone app selects transactions with a checkbox button at the top right, then
edits them together ([Monarch](https://help.monarch.com/hc/en-us/articles/4402645984916));
Copilot has a bulk-edit bar ([Copilot](https://help.copilot.money/en/articles/7668990-bulk-editing-transactions));
Simplifi's users ask for it on mobile ([Simplifi](https://community.simplifimoney.com/discussion/2991/merged-bulk-edit-transactions-on-mobile)).
iOS Mail and Photos select with a Select button that becomes Done, and act from a bar at the
bottom ([Apple](https://developer.apple.com/documentation/uikit/selecting-multiple-items-with-a-two-finger-pan-gesture),
[GNOME HIG](https://developer.gnome.org/hig/patterns/containers/selection-mode.html)).

## Decision

- **Select** on every list of transactions: Transactions, an account's page, and the lists in
  reports. While selecting, a tap ticks a row (a round tick at its start) instead of opening it,
  and Select all takes Select's place.
- Only what's shown can be ticked: search or filter first, then Select all. Rows Monarchy works
  out itself (a paycheck's gross, deductions and shares) can't be ticked.
- **A bar over the tab bar** holds Done, how many are ticked, Category and Tags, all on one line
  down to an iPhone SE. Done was at the top at first (v0.64.0), which meant scrolling back up
  after tagging (user feedback, Dec 2026); iOS Mail keeps its actions together at the bottom.
- **Category** opens the usual picker; a pick categorizes them all by hand, as one pick, and the
  rows show the category. The bar always says "3 selected", as it does after tags (it said
  "Categorized 3" until v0.65; the user wanted the two to match). There's no offer to make a
  rule: the merchants usually differ.
- **Tags** opens the tag picker: a tick where all of them have the tag, a dash where some do
  ([PatternFly](https://www.patternfly.org/patterns/bulk-selection/)). Ticking an empty or
  dashed tag gives it to all of them; unticking takes it off all. Each tap saves at once.
- Each change is all or nothing: if one transaction has gone, nothing changes.

## Consequences

- Picking many at once counts like a pick by hand: rules' "all but hand-filed" leaves them
  alone, and moving AI's picks counts in the AI log.
- Tabs can't be switched while selecting; Done comes first, as in iOS Photos.
