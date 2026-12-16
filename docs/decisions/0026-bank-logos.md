# 0026. Bank logos on Accounts

**Status:** Accepted (2026-12-16). The user asked for bank logos in front of accounts, chose
real logos drawn in one color (option A of 2 shown in chat), and approved the plan.

## Context

Accounts showed only names, so telling cards apart meant reading them. Finance apps such as
Apple Wallet, Monarch and Copilot put the bank's logo in a small round badge before each
account's name ([Apple HIG: Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables):
an image at the leading edge of a row).

Three things constrain it:

- **Nothing loads from elsewhere.** The CSP allows images only from the app itself, and no
  third-party CDNs (CLAUDE.md). The logos have to ship in the app.
- **Color means category only** (requirement R3). Banks' colors would add 3 more.
- **The logos are the banks' trademarks.** They label the person's own accounts, nothing more.

## Decision

- Each account card on Accounts starts with a round badge (`.bank-logo`): the Chase, American
  Express or Wells Fargo logo, drawn in the text color on the page's background color.
- The shapes come from [Simple Icons](https://simple-icons.org) 16.41.0 (CC0), copied into
  `src/app/bankLogos.ts` as one path each (a data file the copy check skips). There's no new dependency.
- Any other bank gets the first letter or digit of the account's name.
- The badge is hidden from VoiceOver: the name beside it says the same.

## Consequences

- A new bank format adds its logo to `bankLogos.ts`, or keeps the letter.
- Brand colors stay out, so R3 holds without an exception.
