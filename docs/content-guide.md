# Content guide

How Monarchy's on-screen text is written. `build/copy.test.ts` checks every string in `src/`
against it on each `npm run check`, so text that breaks a rule fails the build. The word lists
live in `build/copy.ts`.

It follows Apple's Human Interface Guidelines ([Writing](https://developer.apple.com/design/human-interface-guidelines/writing),
[Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)), Shopify
Polaris ([actionable language](https://polaris.shopify.com/content/actionable-language),
[grammar and mechanics](https://polaris.shopify.com/content/grammar-and-mechanics)), GOV.UK
([writing for user interfaces](https://www.gov.uk/service-manual/design/writing-for-user-interfaces))
and Material ([writing](https://m3.material.io/foundations/content-design/style-guide/ux-writing-best-practices)),
plus what this project's user has asked for.

## Before writing

- **Change the screen, don't explain it.** If text is needed to say how a screen works, the
  screen is wrong. No notes, hints or footnotes (user feedback, Dec 2026). A muted sentence is
  allowed only for the reasons in `docs/design-guide.md` rule 7, and only from `HELPER_TEXT` in
  `build/copy.ts`.
- **Don't repeat what the screen shows.** A switch that's off doesn't need "Off until you turn
  it on"; an empty list doesn't need to say it's a list.
- **Use the user's words.** A name the user chose is used exactly (Home Maintenance, Deficit,
  categorize). Retired words are in `RETIRED` in `build/copy.ts`; add one whenever a name changes.
- **Use the words finance apps use** for money (Spent, Income, Cash flow, Deficit), not ones
  invented for this app.

## Rules the check enforces

| Rule                                                                                      | From                             |
| ----------------------------------------------------------------------------------------- | -------------------------------- |
| A button says what it does, with a verb where it acts. Not Yes, No, Submit or Click here. | Apple, Polaris, GOV.UK           |
| Buttons are 4 words at most, headings 5.                                                  | Apple ("economy of language")    |
| Sentence case: only the first word and proper nouns are capitalized.                      | Apple, Polaris                   |
| No end punctuation on buttons or headings. `…` on a button means it asks something next.  | Polaris, Apple                   |
| A sentence is 20 words at most; a block of text is 2 sentences at most.                   | GOV.UK, Material                 |
| No filler or chatbot phrasing: simply, easily, seamless, please, you can, in order to…    | Polaris ("skip you can"), GOV.UK |
| No jargon: eviction, invalid, functionality, an error occurred…                           | GOV.UK plain English             |
| No e.g., i.e. or etc.: write "like" or "for example".                                     | GOV.UK                           |
| Numerals, not number words (2 years, not two years).                                      | Material                         |
| No exclamation marks: the app is calm.                                                    | Polaris, GOV.UK                  |
| Typographer's marks: ’ in contractions, “ ” for quotes, … for an ellipsis.                | Apple style                      |

## Patterns

- **Errors** say what happened and what to do, in that order: "Couldn’t save. Try again."
  Never blame; say whether anything changed ("Nothing was changed.").
- **Empty states** say what's missing and the one action that fills it: "Nothing here yet.
  Import statements to see where your money goes."
- **Confirmations** name the action on the button ("Delete rule", "Keep it"), not "OK".
- **Placeholders** give an example ("Search, like daycare or Lyft"), never instructions.
- **Text not shown on screen** (an AI prompt) is marked with a `// Not on screen` comment so the
  check skips it.

## In chat

The same rules apply to what I tell the user: short, plain, no terms the user hasn't seen. Name
things the way they appear on screen ("the category picker", not "CategoryPicker" or "the sheet").
