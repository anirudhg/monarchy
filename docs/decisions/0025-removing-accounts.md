# 0025. Removing an account

**Status:** Accepted (2026-12-16). The user asked to allow removing accounts and approved the
plan in chat.

## Context

Accounts are made on import and couldn't be removed: a wrong or test import stayed for good.
Removing an account is destructive, so it's confirmed in one deliberate step that says what's
lost ([Apple HIG: Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts),
[Google Play: designing deletion](https://android-developers.googleblog.com/2024/03/designing-your-account-deletion-experience-google-play.html)).

## Decision

- **Where:** at the end of an account's transactions (tap it on Accounts), a "Remove account"
  text button, set apart as the design guide's `.danger` (no red: requirement R3).
- **Confirm:** a sheet, "Remove Amex card?", saying how many transactions and imports go with it,
  and that rules and categories stay. "Remove account" and Cancel. No typing to confirm, as with
  deleting a category.
- **What goes:** the account, its transactions and its import history, in one transaction.
  Rules, categories, other accounts, and AI's and your answers about merchants stay.

## Consequences

- A wrong import can be undone by removing its account and importing again.
- There's no undo after confirming. If that matters, the sheet can offer exporting first, once
  backups exist (requirement P3).
