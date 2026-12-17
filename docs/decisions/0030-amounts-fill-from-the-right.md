# 0030. Amounts fill from the right

**Status:** Accepted (2026-12-17). The user's choice, for every money field.

## Context

Typing amounts from a pay stub meant finding the decimal point on the iPhone's keypad, and the
fields showed raw text like 5566 without cents or commas. The user asked for the cents to be
always there, so 20 is $0.20 and 220 is $2.20, with commas as the number grows, as payment apps
do.

This is the cash-machine style of money entry: digits come in from the right and the amount is
kept as whole cents, never as a float ([codeburst](https://codeburst.io/currency-input-for-react-de1c1f1a5877),
[float-mask, after YNAB's price inputs](https://www.npmjs.com/package/float-mask)). Browsers have
no currency input of their own.

## Decision

- Every money field (paycheck set-up and check-ins, and the rule sheet's amounts) is an
  `AmountField`: a number pad (`inputMode="numeric"`), the value shown formatted (`$1,234.56`)
  with `$0.00` as the placeholder, and the caret kept at the end.
- What's typed is read as digits of minor units (`typedAmount` in `src/domain/money.ts`): a digit
  typed adds one on the right, delete takes the last off, pasting `1,234.56` gives $1,234.56.
  Nothing, or only 0, is empty. Up to 12 digits.
- Fields take positive amounts only. A refund in ESPP is the Subtract button.

## Consequences

- A rule can't be "less than $0" any more; an empty or 0 amount asks for an amount.
- Pasting a whole number like 1234 gives $12.34.
