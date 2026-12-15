# 0019: A design language, and Settings like iOS Settings

**Status:** Accepted (Dec 2026)

## Context

Screens had grown their own looks. In Settings, "Categories and rules" was a row, then "AI
categories" a section title, "AI picks you changed" a different title, the usage counts a
disclosure box, and muted notes explained things the user doesn't need ("This should go down as
AI learns from your picks"). The rule sheet chose money in or out with 3 buttons while every
other choice on it was a field. The copy check didn't catch the note because it checked how
text was written, not whether it should be there (user feedback, Dec 2026).

## Decision

- `docs/design-guide.md` lists the parts screens are built from, with the Apple Human Interface
  Guidelines pattern each follows (lists and tables, settings, toggles, pop-up buttons,
  segmented controls, buttons). A design check fails the build on a class a screen uses or
  styles.css styles that isn't a listed part.
- A muted sentence is allowed only for an error or warning, an empty state, privacy, a how-to
  step or a result, and only from `HELPER_TEXT` in `build/copy.ts`, each with its reason.
- Settings is grouped rows: Categories and Rules (two rows since 2026-12-15, decision 0016); AI, with the key row (Remove) and the switch,
  or a Set up AI row; and Usage, a page with AI picks you changed by month and the usage counts
  in 2 groups (Rules, Picking a category).
- A segmented control switches views only. Choosing a value in a form is a field: the rule
  sheet's Money field has In or out, In and Out (decision 0011).

## Consequences

- A new look means adding a part to the guide on purpose, which shows up in review.
- Removed notes: how Categories works, what archiving does, how rules are ordered, what the
  duplicates review means, that a new sub-category takes the transaction, and the Settings notes.
- The usage counts are one tap further away, which is fine: they're for checking how features
  get used, not for every visit.
