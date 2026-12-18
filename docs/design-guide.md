# Design guide

How Monarchy's screens are built. Monarchy is used on an iPhone, so it follows Apple's
Human Interface Guidelines (HIG) for iOS, in a plain web build. Text has its own guide,
`docs/content-guide.md`.

**The check:** `build/design.test.ts` runs in `npm test`. Every class a screen uses, and every
class `src/app/styles.css` styles, must be a part listed under **Parts** below. A new look
means adding a part here first, on purpose, and saying which HIG pattern it follows.

## Rules

1. **One way to do each thing.** Before adding a part, use one that's here. Two screens that
   do the same thing look the same.
   Source: HIG, [Consistency](https://developer.apple.com/design/human-interface-guidelines/designing-for-ios).
2. **Settings and lists are grouped rows.** Rows sit on a rounded surface, one per line: a row
   that opens a page ends in `›`, a row with a switch has the switch on the right, a row with a
   value has the value on the right. A section's name sits above its group in the one
   section-title style; a group of more than a couple of rows gets one, so groups don't run
   together (Settings: Organize, Income).
   Sources: HIG, [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)
   (inset grouped style), [Settings](https://developer.apple.com/design/human-interface-guidelines/settings).
3. **A switch turns one thing on or off, at once.** No Save button after it.
   Source: HIG, [Toggles](https://developer.apple.com/design/human-interface-guidelines/toggles).
4. **A choice in a form is a field.** Picking one of a few values (like money in or out) is a
   select field, labelled like the fields around it.
   Source: HIG, [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons)
   ("a flat list of mutually exclusive options").
5. **A segmented control switches views, not values.** It sits at the top of what it changes,
   like the report and period in Reports, or Claude and OpenAI in Set up AI.
   Source: HIG, [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls).
6. **Secondary pages, not disclosure boxes, for less-used things.** Things most people rarely
   need (like usage counts) go on their own page behind a `›` row.
   Source: HIG, [Settings](https://developer.apple.com/design/human-interface-guidelines/settings)
   ("minimize the number of settings" on the main screen).
7. **No helper lines.** A muted sentence under a control is only for: an error or warning, an
   empty state, what leaves the phone (privacy), a step in a how-to page, or a result just
   reached. The copy check holds each one to a list, `HELPER_TEXT` in `build/copy.ts`, with
   its reason. If a screen needs explaining, change the screen. Apple allows a footer under a
   group; Monarchy uses one only for these.
8. **Fingertip-sized.** Every control is at least 44 by 44 points.
   Source: HIG, [Layout](https://developer.apple.com/design/human-interface-guidelines/layout).
   `e2e/ios.spec.ts` checks it on every tab.
9. **One primary button per view.** It's filled; the others are outlined (`.secondary`) or text
   (`.link-button`). Something that deletes is a text button set apart at the end (`.danger`).
   Source: HIG, [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons).

## Parts

Every class the app may use. A name ending in `*` is a family: a chart's own pieces.

| Part              | Classes                                                                                                                                                         | Use                                                                                                                                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App frame         | `.app`, `.with-banner`, `.page-layer`, `.bottom-bar`, `.tabs`, `.back`, `.title-action`                                                                         | The page, the tab bar and the back button. Every page has one `h1`; an action on what the page is about (an account's Edit account) sits under it in `.title-action`, not in the bar with the back link, where Edit reads as editing the list.  |
| Page motion       | `.swiping`, `.swipe-under`, `.settling`                                                                                                                         | Swipe back.                                                                                                                                                                                                                                     |
| Section title     | `.section-title`                                                                                                                                                | The only heading style inside a page. Names the group below it.                                                                                                                                                                                 |
| Grouped rows      | `.group`, `.nav-row`, `.switch-row`, `.value-row`                                                                                                               | Settings-style rows on a rounded surface. `.nav-row` opens a page (`›`), with its value before the `›` in `.count` where it has one, `.switch-row` holds a switch, `.value-row` has a value or one text button on the right.                    |
| Plain list        | `.plain-list`, `.row-button`                                                                                                                                    | A list of tappable rows without a surface, like rules.                                                                                                                                                                                          |
| Transaction row   | `.transactions`, `.tx-row`, `.tx-main`, `.tx-merchant`, `.tx-amount`, `.incoming`, `.tx-meta`, `.tx-search`, `.tx-sheet-amount`, `.bank-text`, `.list-controls` | One transaction in any list, the same everywhere. Above it, `.list-controls` keeps Filter, Sort and Select on one row down to 320 wide, Sort’s choice in full.                                                                                  |
| Selecting         | `.tx-pick`, `.tx-check`, `.tx-check-space`, `.tx-body`, `.select-bar`, `.select-count`                                                                          | Select on a list of transactions, as in iOS Mail: a round tick on each row, Select all in place of Select, and a bar over the tab bar with Done, the count, Category and Tags (decision 0033).                                                  |
| Card              | `.card`, `.notice`, `.account-card`, `.bank-logo`                                                                                                               | A block that asks one question or shows one result, with its buttons. An account's card starts with its bank's logo (`.bank-logo`). Something to fix first is a `.card.notice` alert, in the warning colour, at the top.                        |
| Field             | `.field`, `.field-row`, `.field-button`, `.field-button-value`, `.toggle`, `.amount-row`, `.amount-and`, `.preset-row`, `.choices`                              | A label above its control. Choices among a few values are a `select`; a choice from a long list (a category, tags) is a `.field-button`, its label inside, opening a picker. A money field fills from the right (`AmountField`, decision 0030). |
| Buttons           | `.secondary`, `.link-button`, `.danger`, `.file-button`, `.file-name`, `.button`                                                                                | Filled is primary; `.secondary` is outlined; `.link-button` is text; `.button` is a link drawn as a button.                                                                                                                                     |
| Segmented control | `.segmented`, `.period-stepper`                                                                                                                                 | Switches the view, at the top of what it changes.                                                                                                                                                                                               |
| Text              | `.muted`, `.small`, `.count`, `.kind`, `.form-error`, `.tag`                                                                                                    | Secondary text, numbers, errors. A muted sentence is helper text: see rule 7.                                                                                                                                                                   |
| Sheet             | `.sheet`, `.sheet-open`, `.sheet-backdrop`, `.sheet-title`, `.sheet-section`, `.sheet-actions`                                                                  | A task on top of the page.                                                                                                                                                                                                                      |
| Loading           | `.skeleton`, `.skeleton-*`                                                                                                                                      | Grey shapes where a page's content will be, after 0.2s, under its real heading (`Loading`, decision 0032).                                                                                                                                      |
| Banners           | `.update-banner`, `.ai-banner`, `.ai-banner-text`, `.import-progress`                                                                                           | App-wide status at the top.                                                                                                                                                                                                                     |
| Category picker   | `.picker-*`, `.guesses`, `.guess-buttons`                                                                                                                       | Search, suggestions and the full list. The tag picker is the same, with a checkbox per tag and + New tag from the search.                                                                                                                       |
| Categories        | `.category-list`, `.category-actions`, `.archived-list`                                                                                                         | The Categories page.                                                                                                                                                                                                                            |
| Rules             | `.rule-list`, `.rule-match`, `.rule-text-row`, `.rule-ranges`                                                                                                   | The Rules page and rule sheet.                                                                                                                                                                                                                  |
| Filter            | `.filter-*`                                                                                                                                                     | The filter sheet, on Transactions and each report: sections for accounts, categories, Only with and Leave out (tags).                                                                                                                           |
| Import            | `.review-pair`                                                                                                                                                  | Import review.                                                                                                                                                                                                                                  |
| How-to steps      | `.steps`                                                                                                                                                        | Numbered steps: Set up AI, Get statements, and the Add to Home Screen card.                                                                                                                                                                     |
| Reports           | `.report-head`, `.report-actions`, `.report-save`, `.report-total`, `.breakdown`, `.breakdown-*`, `.dim`, `.picked`                                             | The report header: its figures, then one row with Filter (counting what it limits), Reset while it differs from how it opens, and Save view on the right (greyed out until the report differs from what's saved); and the Spending breakdown.   |
| Cash flow chart   | `.cash-flow`, `.flow-*`, `.halo`                                                                                                                                | The cash flow chart and its card.                                                                                                                                                                                                               |
| Trend chart       | `.trend`, `.trend-*`, `.ahead`                                                                                                                                  | The monthly trend.                                                                                                                                                                                                                              |
| Recurring         | `.agenda`, `.agenda-*`, `.recurring-*`                                                                                                                          | Next 30 days as an agenda, and the collapsible sections under it.                                                                                                                                                                               |
| Sum field         | `.sum-field`, `.sum-input`, `.sum-entries`, `.sum-entry`                                                                                                        | Amounts typed one at a time and added up, like YNAB’s calculator: Add keeps the keyboard up, and tapping an amount takes it off. Paycheck set-up and check-ins.                                                                                 |
