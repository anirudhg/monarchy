# 0025. Removing an account

**Status:** Accepted (2026-12-16). The user asked to allow removing accounts and approved the
plan in chat. Revised the same day (v2, below): the user found it too far down.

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

## v2: Edit at the top, with rename (2026-12-16)

At the end of the transactions, "Remove account" meant scrolling the whole list. It moves behind
"Edit" at the top right of the account's page, on the line with the back link, as Apple's apps
and Monarch put a detail page's actions
([Apple HIG: Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)).

- **Edit** opens a sheet titled with the account's name: a Name field with Save and Cancel, and
  "Remove account" set apart at the end. Removing still asks first, as above.
- **Rename** (the user asked for it too): the name can't be empty or another account's,
  ignoring case. Columns chosen for another bank (decision 0023) find their account by name, so
  they follow the new one.
- No swipe-to-delete on the Accounts list: it would fight swipe-back, and nothing shows it's there.

## v3: Edit account under the account's name (2026-12-18)

"Edit" at the top right read as editing the transactions listed below it (user feedback): on iOS
an Edit button in the bar puts the list below into edit mode
([Apple: EditButton](https://developer.apple.com/documentation/swiftui/editbutton),
[Apple: Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)).
It's now **Edit account**, a text button right under the page's title, which is the account's
name (since v0.66), so it reads as acting on the account. The sheet it opens is unchanged.
