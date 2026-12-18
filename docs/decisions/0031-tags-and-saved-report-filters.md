# 0031. Tags, and each report's own saved filter

**Status:** Accepted (2026-12-18). The user's choices: One-off is a built-in tag, a filter can
keep only some tags or leave some out, rules can add tags, and each report keeps its own filter,
saved with a Save button.

## Context

The user wanted their own tags and a way to take one-off purchases out of reports. Other apps
hide a single transaction from every report ([Monarch](https://help.monarch.com/hc/en-us/articles/4405041904916))
or leave out a whole category ([Copilot](https://help.copilot.money/en/articles/9718801-excluded-transactions),
[Lunch Money](https://support.lunchmoney.app/setup/categories/category-properties)); none leaves
out by tag, which their users ask for ([Lunch Money](https://feedback.lunchmoney.app/transactions/p/reimbursable-tag),
[Simplifi](https://community.simplifimoney.com/discussion/comment/25801/)). A tag covers both:
group things across categories (Kids), and leave out what's unusual (One-off).

The user also wanted a report to open the way they left it, with a Save button that only works
once something differs from what's saved (as in [Basis](https://design.basis.com/patterns/saved-views)
and [Cloudscape](https://cloudscape.design/patterns/general/filter-patterns/saved-filter-sets/)),
and each report with its own filter rather than one shared by all.

## Decision

- **Tags:** any number per transaction, from a Tags row on the transaction sheet: a picker with
  search, a checkbox per tag and + New tag from what's typed. Each tick saves at once. Names are
  tidied, up to 40 characters, and unique ignoring case. Settings › Tags renames and deletes
  them; deleting takes the tag off transactions, rules and saved report filters, and a rule left
  with no category and no tag goes too.
- **One-off is built in:** listed first, renameable, never deleted. Its id is the same in every
  household (`one-off`), and it's only stored once renamed. The old one-off mark on transactions
  (never shown) becomes this tag in schema v14.
- **Filters:** the filter sheet (Transactions and each report) has **Only with** (keep
  transactions with any of these tags) and **Leave out** (drop those with any of these). Both can
  be used at once: Only with Kids, Leave out One-off. Paycheck parts carry their deposit's tags.
- **Rules:** a rule may add tags, and may only tag ("Don't categorize"). The newest matching rule
  with a category still files a transaction; every matching rule adds its tags, newest first, and
  never removes any. Saving a rule offers to add its tags to past matches that lack them.
- **Each report has its own filter.** Spending, Cash flow, Trends and Recurring each keep theirs
  while the app is open. **Save**, next to Filter, keeps what the report shows now (its filter,
  and Month or Year, or Recurring's how often) as what it opens with, and is greyed out until
  that differs from what's saved (or from how the report starts, before any save). Dates are
  never saved: the period sets them.
- **Since v0.66** Save is **Save view** (the user's name for it), and the line spelling out the
  filter is gone from reports and Transactions (the user found it cluttered, worst with many
  filters). Filter counts what it picks instead ("Filter · 2"), as mobile filter buttons commonly do
  ([Kodeco](https://www.kodeco.com/718-6-best-practices-for-mobile-app-search-filtering)); what's
  ticked shows in the Filter sheet's sections. A report's Filter, Clear (a text button, shown
  while filtered) and Save view share one row under its figures, Save view on the right; on
  Transactions, Clear stays on the line counting what's shown. An account's page, which said
  its account only in that line, is titled with the account's name.

## Consequences

- This replaces the shared report filter of decisions 0016, 0020 and 0021: a filter set on one
  report no longer applies to the others.
- Tags never leave the phone; AI sees only what the README lists.
- The backlog's shared filter model (requirement R6's "filters carry across reports") stays in
  the backlog, now as something the user chose against for now.
- **What Filter counts (v0.67, the user's rule):** each tag, each account and each category is
  one, and the dates are one. A category ticked whole counts once; ticked in part, each of its
  ticked sub-categories counts; Uncategorized is one. A section with nothing ticked counts once,
  since it still filters. Until v0.67 each section counted once, so two tags left out read
  "Filter · 1".
- **Accounts and categories count the smaller side (v0.69, user feedback):** what's ticked, or
  what's left out where that's fewer, so leaving out one sub-category of 58 reads "Filter · 1",
  not 18 (every other category counted as picked), and the section reads "All but 1". This
  changes v0.67's count for those two sections; tags and dates count as before.
- **Reset replaces Clear on reports (v0.71, user feedback):** there was no way back to how a
  report opens short of reopening the app, and the user didn't want more buttons. Reset takes
  Clear's place in the row, shown only once the report differs from how it opens (what's saved,
  or how it starts): its filter, period, how often, another month or year, or what's followed or
  tapped in Trends. One tap puts all of that back. A saved filter comes back, not everything:
  Clear removed the filter whatever was saved. Transactions keeps Clear. A second tap on the
  Reports tab to reset was offered and turned down.
- **The tag sections are "Only with (tags)" and "Leave out (tags)"** (the user's names, v0.67),
  so they read as tags among Dates, Accounts and Categories.
