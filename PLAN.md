# Plan

Status of the work. Update this in the same commit as the work.
Spec: see `docs/requirements.md`.

## Milestone 0: setup ✅

- [x] Tooling, CI, GitHub Pages deploy, strict CSP with tripwires, offline PWA, tap-to-update, persistent storage

## Milestone 1: data foundation ✅

- [x] Money type: integer minor units, exact parsing, formatting
- [x] Data model: households, accounts, categories, sub-categories, transactions, imports
- [x] IndexedDB storage with append-only migrations; fails loudly, never falls back to memory
- [x] Default categories (Monarch-based plus the spec's Children additions), seeded on first launch
- [x] Categories screen and bottom tab bar
- [x] Docs: requirements from spec, decisions 0007 (IndexedDB), 0008 (AI exception), 0009 (shared origin)
- [ ] **Verify** the Monarch default list against Monarch's Settings → Categories (see docs/research/categories.md)

## Milestone 2: import ✅

- [x] Parsers for Chase card, Chase checking and Amex (format detected from the header), with synthetic fixtures
- [x] Merchant normalization
- [x] Duplicate detection (decision 0010): exact keys plus occurrence counter; near matches go to review
- [x] Card payments and transfers auto-tagged so they don't count as spending (removed in milestone 3: rules replace it)
- [x] Import screen: multi-file, account picker (suggested from file name), preview, review, summary
- [x] Home: per-account "uploaded through" and "not uploaded yet" months
- [x] Transactions list (read-only), grouped by month
- [ ] Check parsers against real exports on the phone (sign conventions are verified per file; warnings shown)

## Milestone 3: categorization (in progress)

- [x] Manage categories in the Categories tab (spec v1.1): create, rename, archive/restore, and delete.
      Deleting leaves its transactions uncategorized unless you pick one sub-category to file them under.
      Duplicate names are refused (unique within their level, ignoring case).
- [x] One "Account Transfer" sub-category for every move between your own accounts (card payments
      included), so it nets to about zero. Replaces "Transfer" and "Credit Card Payment": a migration
      moves existing transactions and keeps any name you've changed. College Savings (529) stays separate.
- [x] Trimmed default categories (15 categories, 52 sub-categories; categories doc) and a Saving type
      (types: Income, Spending, Saving, Other). Schema v7 starts fresh: deletes all categories,
      sub-categories and rules, leaves every transaction uncategorized, and seeds the new list.
      Decision 0013.
- [x] Bank category → sub-category mapping: a fixed table inside the app, not shown or editable
      (`src/domain/bankCategories.ts`, Chase's categories and Amex's detailed ones; vague ones like
      "Bills & Utilities" are left out). After rules, it fills where AI won't (off, unsure, or a
      name that can't be sent; since v0.68); it never overwrites. For people without AI on (not the main user, but kept on
      purpose).
- [x] Rules (merchant, amount range, date range). Every time you file a transaction by hand, ask
      "Make a rule from this?" (merchant and category filled in; since v0.65 a card in the
      transaction's sheet, which stays open, and "Not now" hides it). On save, show a
      count of past matches and offer: apply to all, all but hand-filed, or none. Edits compare the
      rule's old and new versions (old matches still in the old category count as the rule's own);
      transactions store no rule id. Rules match the cleaned merchant with contains, starts with or ends
      with (case-insensitive); the cleanup drops card numbers, so "starts with Payment to Chase Card
      Ending in" catches every card. No default rules: import-time card-payment detection is removed,
      and when you file a card payment or transfer by hand, the "Make a rule from this?" prompt
      suggests a "starts with" rule that you save as a normal rule. When two rules match,
      the most recently saved wins (saving an edit makes a rule the newest). Before saving, if past
      matches also fit another rule that files them differently, warn with counts per rule and confirm.
      Decision 0011. Rules live under Categories → Rules.
- [x] On-device usage log, to learn whether the rule options earn their place in the UI. Count rule
      saves and which choice was picked (all / all but hand-filed / none), and how often "all but
      hand-filed" was offered at all. Count rule edits vs new rules, and for edits, how many of the old
      version's matches moved with it or no longer matched. Counts only, no merchants or amounts.
      Stored in IndexedDB, never sent anywhere. Shown in Settings.
- [x] Category editing in the Transactions list (tap a transaction)
- [x] Settings tab: the API key (stored per household, shown only as its
      last 4 characters, removing it turns AI off), plus the usage counts.
- [x] "Set up AI" page, its own page so it opens from Settings now and after an import later, and
      goes back there when done (Apple: don't use Settings for setup). Every step on one page: buy
      $3 of credit with auto-reload off; optional Monarchy workspace with a $3 monthly limit; create
      a key (past the identity federation offer) and copy it; Paste key. Console buttons open in
      Safari on iOS (undocumented `x-safari-https:`, works from the home-screen app), a plain link
      elsewhere. "Paste key" reads the clipboard and then clears it. Settings shows only the key's
      state.
- [x] Part 2: "Categorize new imports with AI" switch in Settings, shown once a key exists. On
      means every import runs AI by itself (with the banner). Turning it on asks "Also categorize
      the 38 uncategorized transactions now?": only uncategorized ones AI hasn't tried, never
      redoing earlier picks.
- [x] AI categorizing with every safeguard in decisions 0008 and 0012: one module sends
      everything (`src/ai/categorize.ts`, plain fetch), the CSP allows exactly
      `https://api.anthropic.com`, Trusted Types on, up to 50 of your past picks as examples.
      Claude Haiku 5.5, no thinking, answers limited by a JSON schema to your sub-categories or
      "unsure" (unsure stays uncategorized). Each merchant is asked once and its answer saved,
      unsure included (schema v9). Check on the
      phone with a real key: picks, cost per import, and Trusted Types not breaking anything.
- [x] One-line definitions with examples for every built-in sub-category, to send with each
      request (`src/domain/subcategoryDefinitions.ts`, approved in the definitions doc). The same for
      every household; sub-categories you make go to AI by name only.
- [x] AI log instead of an accuracy check (decision 0014 withdrawn, v0.16): Settings shows, by month,
      how many transactions AI categorized and how many of those you moved to another category.
      Claude Haiku stays (the cheapest model); setup recommends no more than $3 of credit.
- [ ] Watch the monthly share of AI picks you change. It should go down as your picks teach AI
      (examples); if it doesn't, reassess (definitions, examples, or a stronger model with a new
      decision).
- [x] Cleaner merchant names on the device (decision 0015): about 40 big brands' bank spellings
      ("AMZN Mktp US*…" → Amazon, "APPLE.COM/BILL" → Apple), each with a made-up test example.
      Zelle and Venmo keep who was paid. The transaction sheet shows the bank's text when it
      differs. Names stored by older versions are cleaned up once at startup; rules follow the
      new names when they'd match exactly the same transactions, and Settings lists what changed
      and what to check. Check on the phone that names look right.
- [ ] Rename a merchant by hand (every transaction like it, and future imports). Deferred by the
      user, Dec 2026.
- [ ] Maybe: AI cleans up names. Only the cleaned-up name is sent today; sending the raw bank
      text (which can hold account digits and the names of people paid) would need a decision
      record and the user's sign-off. Revisit after seeing real names with the brand table.
- [x] After an import, offer "Let AI categorize the 46 uncategorized transactions?" [Categorize
      with AI] [Not now]. With no key, it opens "Set up AI" and carries on once a key is saved.
      It runs app-wide: a banner above the tabs shows progress ("12 of 38 merchants", counted from
      the streamed reply), so you can leave the page, then the result with [See] and dismiss.
      iOS pauses the app soon after you switch away, which cuts the job off: it restarts by itself
      when you come back (saved answers aren't asked again), and the database reopens if iOS closed
      it. Unexpected errors name their type ("Something went wrong (UnknownError)").
- [x] Part 2: the offer becomes "Let AI categorize these 46, and future imports?" [Turn on] [Not
      now], never on app open. Since 2026-12-16 it's shown after every import that leaves
      anything AI hasn't tried, until AI is on (the user's choice; it was once only). Turn on
      sets up a key first if needed. Transactions asks too, in the same card at the top ("Not
      now" there lasts until the app is reopened); with AI on, a card says "38 uncategorized AI
      hasn’t tried yet" [Categorize with AI]. The user found the app works best with AI on. No step asking you
      to adjust categories first: the default list is built for AI, and categories are found by
      guesses and search, not by scrolling (categories doc).
- [x] Picking a category, overhauled (Dec 2026). The transaction sheet shows the category as a
      button and up to 3 one-tap guesses: how you or your rules filed the same merchant, then AI's
      saved answer, then your recent picks. A pick saves straight away (then "Make a rule?").
      The button opens the picker: search at the top, the full list below grouped by category.
      Search runs on the phone over names, category names, the merchants in the definitions and a
      list of related words per built-in sub-category (`src/domain/relatedWords.ts`, "daycare" →
      Child Care). Usage counts, never the typed text: picks from guesses, from search (and the
      result's rank), from the list after searching or without searching, and searches with no pick.
- [x] Rule amounts: Amount and Dates are separate sections on the rule form. Amount offers is,
      between, more than and less than; a rule made from a transaction starts on "is" with its
      amount (decision 0011). No data change: all four save as a lowest and highest amount.
- [x] Picker, round 2: "+ New sub-category “Dog walker”" at the end of search results, named
      from the search. It asks which category, with a guess filled in (the top result's, for the
      whole search or its longest word; else the transaction's current one or first suggestion),
      files the transaction and offers "Make a rule?" as usual. Not offered when that name exists.
      ("Find others that might fit?" dropped: the rule offer already finds the same merchant's
      past transactions, and an AI version would send filed merchants again.)
- [ ] After a few weeks of use, go over the picker usage counts with the user before deciding on
      true semantic search.
- [x] Removed the "· AI" tag from transaction rows (user feedback, Dec 2026). The source is still
      stored, for the AI log.

## Milestone 4: reports (moved ahead of paycheck breakdown, Dec 2026)

- [x] Filter and sort the transactions list (user feedback, Dec 2026): [Filter] opens a sheet
      with dates (This month, Last month, This year, or From/To) and categories (ticking one
      ticks its sub-categories; plus Uncategorized). A line shows what's applied, how many match
      and their total, with [Clear]. Sort: newest, oldest, largest or smallest amount (by size;
      amount sorts drop the month headings). Kept while the app is open. Logic in
      `src/domain/transactionFilter.ts`, for reports to reuse.
- [x] Filter by account, and [All]/[None] for categories (user feedback, Dec 2026): every box
      starts ticked; None means no transactions until some are ticked again. The Accounts
      section shows only with more than one account.
- [x] Shorter filter sheet (user feedback, Dec 2026): Dates, Accounts and Categories are rows
      that open and close, each saying what's ticked ("All", "Groceries", "2 of 5"), so the
      sheet fits on one screen. Categories show one row each; an arrow opens the sub-categories.
      Follows the usual mobile filter pattern (collapsible sections, live count on a sticky button).
- [x] Fewer tabs (user feedback, Dec 2026): Accounts, Transactions, Settings, and Reports next.
      Home became Accounts, with Import as a page opened from it; Categories and rules is a row
      in Settings, since it isn't visited often. Pages open over a tab with a back link and stack
      (Import, then "Set up AI"), keeping their state underneath. Follows Apple's advice to use as
      few tabs as needed.
- [x] Reports tab: spending by category (decision 0016). A month or a year (‹ ›), the total
      spent, and a ranked list with a thin bar per category; tap a category for its
      sub-categories, and a sub-category for its transactions. Filter by account and category.
      Expense categories only; refunds count against their category.
- [x] Tapping a report row or an account opens its transactions (user feedback, Dec 2026); the
      arrow on a category opens its sub-categories in place.
- [x] Cash flow report (decision 0017): a Sankey sized for a phone, money in on the left and out
      on the right through one trunk; In, Spent and Kept at the top (dropped in v0.65); tap a box for its amount,
      its transactions, or to split a category into sub-categories. Reports switch between
      Spending and Cash flow.
- [x] Count uncategorized money and transfers in both reports (user feedback, Dec 2026): in
      full, netted, shown like any other category. An uncategorized deposit is negative
      spending; in the Sankey a negative box moves to the money-in side. Flagging them waits
      for milestone 6.
- [x] Cash flow grouped as Taxes, Savings and Expenses (user feedback, Dec 2026), with
      Expenses flowing on into its categories in a third column; a category or Savings splits
      into sub-categories. Taxes withheld from paychecks show once paycheck breakdown is set up
      (milestone 5).
- [x] Transactions open inside the tab you're in (user feedback, Dec 2026): a report row, a cash
      flow box or an account opens a Transactions page with "‹ Reports" or "‹ Accounts", and
      back returns to the screen as it was left. Each tab keeps its own pages; tapping the tab
      you're on goes back to its top. The Transactions tab keeps its own filter.
- [x] Swipe right on a page to go back (user feedback, Dec 2026), with the screen underneath
      showing. Check on the phone how it feels.
- [x] No explanatory notes under the reports (user feedback, Dec 2026): the screens should make
      it clear.
- [x] Trends (decision 0018): a year's spending month by month as bars, with a dashed average
      that leaves out empty months and the month in progress. Pick a category under the chart
      to follow it; tap a month for its amount, and open that month's Spending report as a page.
- [x] Each report keeps its own Month/Year choice, starting on Month for Spending and Year for
      Cash flow (user feedback, Dec 2026).
- [x] Pages in other tabs stay open (user feedback, Dec 2026): leaving an import halfway and
      coming back finds it where it was. Reading files shows "Reading 3 of 8 files…" with a
      progress bar, and a file iOS can't hand over is listed as failed instead of stopping
      the import.
- [x] Two new built-in sub-categories (user feedback, Dec 2026): Savings › Cash & Cash
      Equivalents and Housing › Home Maintenance; schema v10 adds them to existing households
      (decision 0013).
- [x] Rules can match money in, money out, or either (user feedback, Dec 2026; decision 0011).
- [x] Sheets on iOS (user feedback, Dec 2026): a sheet fits above the keyboard, so the end of a
      list can be scrolled to while typing, and the page behind it no longer scrolls. Check on
      the phone.
- [x] Cash flow shows every category, with no "Other" box, and money spent beyond what came
      in shows as Deficit (user feedback, Dec 2026; decision 0017).
- [x] Search transactions by merchant or bank description, from a field at the top of the
      list (user feedback, Dec 2026).
- [x] Uncategorized is always at the end of the picker, ticked when it's the current one, so a
      transaction can be put back (user feedback, Dec 2026).
- [x] Swipe back starts from the left edge or from a sideways drag, even one that starts with
      a tiny move (user feedback, Dec 2026; decision 0016). Check on the phone.
- [x] Sheets don't put the cursor anywhere on their own, except the category search, so the
      rule sheet opens without its match menu open; a sheet ignores a stale keyboard offset
      left behind by iOS 26 (user feedback, Dec 2026).
- [x] Checks against repeat mistakes (retro, Dec 2026): on-screen text follows
      docs/content-guide.md and a copy check fails the build when it doesn't; e2e runs in WebKit
      too, with a test for each iPhone trap in docs/ios-traps.md.
- [x] Cash flow lists a box's transactions under the chart, opening one in place instead of
      going to a Transactions page, under month headings (user feedback, Dec 2026; decision
      0017). Split and Combine sit on the card's title line. If it works well, Spending's
      category rows do the same.
- [x] A design language (user feedback, Dec 2026; decision 0019): docs/design-guide.md, from
      Apple's guidelines, and a design check that fails the build on a style that isn't a part
      in the guide. Muted helper lines only for errors, empty states, privacy, how-to steps and
      results; the others are gone. Settings is grouped rows like iOS Settings: Categories and
      rules, AI (the key with Remove, and the switch), and Usage, a page with AI picks you
      changed and the usage counts. The rule sheet's money choice is a Money field: In or out,
      In, Out.
- [x] Trends shows a tapped month in place: the totals and the category list switch to it, and
      tapping the bar again shows the year (user feedback, Dec 2026; decision 0018). Its card that
      opened the month's Spending report is gone.
- [x] Cash flow: an expense category's % is of expenses, not of all money (user feedback, Dec
      2026; decision 0017).
- [x] CI fails a stalled run after 8 minutes and reruns it once.
- [x] Every report lists transactions in place (user feedback, Dec 2026; decisions 0016, 0018):
      a Spending row or a followed Trends category shows its transactions right under it, as in
      Cash flow, instead of opening a page. Trends rows reach the right edge. Confirmed on a phone,
      v0.38.0.
- [x] Trends opens a category's sub-categories with the same arrow as Spending, and follows one
      the same way as a category (user feedback, Dec 2026; decision 0018). Confirmed on a
      phone, v0.39.0.
- [x] ~~Your year~~: built in v0.40.0 (decision 0020), then removed in v0.42.0 (user, Dec 2026:
      little value as a page). Reports opens on Spending again.
- [x] Cash flow: after Split, the boxes it split into stay highlighted and the rest darkens
      (user feedback, Dec 2026; decision 0017).
- [x] Recurring and subscriptions (decision 0021): a fourth report. Subscriptions and bills found
      from your transactions (weekly to yearly), unclear ones asked once, Next 30 days, yearly
      cost, price changes, and ones that stopped. Your answers kept per merchant (schema v11).
- [x] Settings has a Categories row and a Rules row, each opening its own list; Categories no
      longer has a Rules button above it (user feedback, Dec 2026; decision 0016).
- [x] Recurring v2 (user feedback, Dec 2026; decision 0021 revision): grouped by category with
      totals, a How often filter (All, Monthly, Yearly, Other), Next 30 days as an agenda,
      collapsible sections, the account on each row, missed or late charges allowed, each amount
      at a merchant found apart, and Missing one? to see on the phone why one isn't listed.
- [x] Recurring v3 (user feedback, Dec 2026; decision 0021): a new price joins the old one (a
      mortgage going up isn't stopped), several subscriptions at one merchant each found and
      nameable ("Apple · iCloud"), yearly ones at a busy merchant asked about, and Missing one?
      checks each amount.
- [x] Uber One is its own merchant; a rule can rename what it matches (Rename to), to tell one
      merchant's charges apart; Recurring nets card credits that pay a charge back
      ("reimbursed") (user feedback, Dec 2026; decisions 0011, 0015, 0021). Tags wait until
      these have been tried.
- [x] Recurring rows: one line, always how often · account · yearly cost, then "reimbursed";
      next date, range and earlier price moved to details; "reimbursed" is a label next to the
      name (user feedback, Dec 2026; decision 0021). New York Times, Hulu ("HLU*") and Clear join the brand list (decision 0015).
- [x] Tags (user, Dec 2026; decision 0031): your own tags and the built-in One-off, from the
      transaction sheet and from rules (a rule can only tag); filters keep Only with some tags or
      Leave out some; Settings › Tags renames and deletes them.
- [x] Each report has its own filter, saved with Save to open that way next time (user, Dec
      2026; decision 0031). Replaces the filter shared by all reports.
- [x] Loading shapes on every page, after 0.2 seconds, under the page's real heading; the tab
      bar shows while storage opens (user, Dec 2026; decision 0032).
- [x] The tag picker opens tall, so tapping its search no longer slides the screen up (user
      feedback, Dec 2026; docs/ios-traps.md).
- [x] A sheet with a field low down (New tag) follows the screen to it when the keyboard opens,
      instead of staying half off the top (user feedback, Dec 2026; docs/ios-traps.md).
- [x] Select several transactions to categorize or tag them together, on every list of
      transactions (user, Dec 2026; decision 0033).
- [x] Done moved into the bar at the bottom, so there's no scrolling back up after tagging
      (user feedback, Dec 2026; decision 0033).
- [x] The bar always says how many are selected, after a category as after tags (user
      feedback, Dec 2026; decision 0033).
- [x] The transaction sheet stays open until closed: a category pick comes back to it as tags
      do, with "Make a rule from this?" as a card under the category, and a saved rule comes
      back to it too (user feedback, Dec 2026: picking a category closed the sheet).
- [x] Cash flow: tapping Savings splits it; while a box is picked, any tap on the chart puts it
      down; no In / Taxes / Spent / Kept line above it; Taxes, Savings, Expenses and Left over
      always show their share (user feedback, Dec 2026; decision 0017).
- [x] Save is Save view; no line spelling out the filter on reports or Transactions, the Filter
      button counts it ("Filter · 2"); a report's Filter, Clear and Save view share one row; an
      account's page is titled with its name (user feedback, Dec 2026; decision 0031).
- [x] Cash flow: money out's share on its own line, under the amount, clear of the third column
      (user feedback, Dec 2026; decision 0017).
- [x] Filter counts each tag, account and category (a whole category once), and dates once; the
      tag sections are Only with (tags) and Leave out (tags) (user feedback, Dec 2026; decision
      0031).
- [x] Edit account under the account's name, not Edit in the top bar (user feedback, Dec 2026;
      decision 0025).
- [x] Settings in headed groups: Organize (Categories, Rules, Tags) and Income (Paychecks) (user
      feedback, Dec 2026).
- [x] The bank's category fills where AI won't: AI unsure, a name that can't be sent, or AI off;
      AI still decides first and rules come before both. Schema v15 filled what was already
      uncategorized once (user feedback, Dec 2026: a Chase "Travel" charge stayed uncategorized;
      decision 0011).
- [x] Rule sheet: Categorize as is a box with its label inside, like Tags, opening the category
      picker with search (user feedback, Dec 2026; decision 0011).
- [x] Sort is Newest, Oldest, Largest or Smallest, so Filter, Sort and Select fit one row on an
      iPhone SE; Clear on Transactions is 44px wide (user feedback, Dec 2026).
- [x] Filter counts what's ticked or what's left out, whichever is fewer, for accounts and
      categories: leaving out one reads "Filter · 1" and "All but 1" (user feedback, Dec 2026;
      decision 0031).
- [x] A long sheet's Show and Clear all sit flush at its bottom on an iPhone, with nothing
      scrolling by under them (user feedback, Dec 2026; iPhone traps).
- [x] Recurring: reimbursed only when credits paid the latest two charges, or the second and
      third newest; a one-off match doesn't count (user feedback, Dec 2026; decision 0021).
- [x] Recurring: a price settles once the last two charges match (three for a bill); bills under
      Bills & Utilities are listed though they swing, and keep their schedule through an extra
      charge; a schedule starts again after a long break; paid in full by the two that decide is reimbursed (user feedback, Dec 2026: a power
      bill wasn't listed; decision 0021).
- [x] Reports: Reset takes Clear's place, shown once a report differs from how it opens (as
      saved, or as it starts), and puts back its filter, period, how often and what's picked in
      Trends; Recurring's figures sit apart from the report switch (user feedback, Dec 2026;
      decision 0031).
- [x] Recurring: Next 30 days totals what you pay after credits, like Per month (user feedback,
      Dec 2026; decision 0021).
- [x] Reports run Cash flow, Recurring, Spending, Trends, and open on Cash flow (user feedback,
      Dec 2026; decision 0016).
- [x] AI with an OpenAI key instead of Claude: Set up AI asks Claude or OpenAI, with OpenAI's
      own steps (ChatGPT Pro and Business credits, or $5 of credit; a key with a $3 limit); one
      key at a time; GPT-6 Luna, nothing stored at OpenAI; the CSP allows exactly
      `https://api.openai.com` too (user's sign-off, Dec 2026; decision 0034).
- [x] Remove in Settings asks "Remove your Claude key?" first, and Set up AI asks before a new key
      replaces a saved one (user feedback, Dec 2026; decision 0034).
- [x] Adding a key turns on "Categorize new imports with AI", and Settings offers what's
      uncategorized now (user's sign-off, Dec 2026; decision 0008 amended).
- [x] Set up AI: paste the key into the Key field, which saves it at once, in place of Paste key,
      which made iPhone ask "Allow Paste?" and then failed the first time (user feedback, Dec 2026;
      docs/ios-traps.md). The steps suggest a $1 monthly limit, down from $3 (user's call).
- [ ] Month exclusion

## MVP to share with a friend (Dec 2026, in progress)

The user's list: an import guide, Wells Fargo, Android, a Home Screen indicator and first run,
and a security audit. No backups (requirement P3 stays).

- [x] First run (decision 0022): Accounts shows how to add Monarchy to the Home Screen until it's
      opened from there (Safari's steps on iPhone, an Install button where Chrome offers one, the
      menu steps on other Android browsers). Statements in Safari don't move to the Home Screen app.
- [x] Get statements page: steps for Chase, Amex, Wells Fargo and any other bank, from the empty
      Accounts card and from Import.
- [x] Wells Fargo's headerless download (decision 0023).
- [x] Any other bank: "Which column is which?" on Import, filled in with a guess and checked
      against the first transactions; kept for that bank's later files (decision 0023).
- [x] Android (decision 0024): system Back closes the top page; e2e on an emulated Pixel 7.
- [x] Upgrade test: a first-version database with data opens at today's version.
- [x] Editing an account (decision 0025): Edit at the top right of its page renames it or
      removes it, with its transactions and imports.
- [x] Settings › About has the storage status and version, in place of the footer. The empty
      Accounts screen drops its tagline.
- [x] Bank logos in front of accounts, in one color; other banks get a letter (decision 0026).
- [x] Security audit (Opus at max effort; Fable was out of usage): nothing critical or high.
      Fixes, one commit each:
  - [x] Crash guards: at most 100 million in one transaction, dates from 1900 to 2100, files
        up to 10 MB, cleanup that stays quick on hostile text, and a failed page shows
        "Something went wrong" with Back instead of a blank app.
  - [x] What AI sees (decision 0027): names checked on the way out (no references, dates,
        amounts or account endings), payments between people as their kind only ("Zelle
        payment"), no Transfers picks, and a 2-minute timeout.
  - [x] Storage: household checks on import; a multi-file import saves new accounts and
        every file together, or nothing.
  - [x] CI: a rerun or deploy never puts an older commit over a newer one; no install
        scripts; every action pinned (tested); everything that ships audited (workbox-window
        is now a runtime dependency: it always shipped); statement files ignored in any case.
  - [x] A tighter CSP (decision 0028): no `data:` images or fonts, and the whole policy
        pinned in `security/csp.test.ts`.
- [x] Checked on the iPhone (2026-12-16): the Home Screen card in Safari, the Get statements
      links, a real Wells Fargo download, and the AI offer on Import and Transactions.
- [ ] **Check on an Android phone:** Back closes the top page.

## Milestone 5: paycheck breakdown (spec v1.2) ✅

- [x] RSU Income sub-category (in the default list since schema v7), renamed Equity (v0.59.0)
- [x] v0.58.0: a template typed as free deduction lines, share vests and check-ins. Replaced in
      v0.59.0 after the user found it hard to use (decision 0029).
- [x] Set-up a step per page (decision 0029): how it works, deposit and employer, gross pay, then
      Taxes, 401(k), HSA and ESPP, each added up as typed (the sum field), then a review
- [x] Offered after an import, on Cash flow (Not now until reopened) and on the deposit's sheet
- [x] Fixed categories: Taxes, Retirement, Health Savings (new, under Savings), Equity for ESPP,
      Insurance for Benefits; schema v13 renames RSU Income and converts v0.58.0's templates
- [x] Reports count each paycheck as gross pay in and its totals out; gross pay is the deposit
      plus the totals, so cash matches the bank; negative Equity shows on the money-out side
- [x] "Update?" note for a deposit more than 1% off; Update paycheck reruns the steps from it
- [x] Check-in, the same steps from the year-to-date column, plus the share line and its offset:
      taxes paid in shares count as Equity and Taxes (changes D6), and differences are spread
      over the paychecks since the last check-in
- [x] Feedback from the phone (v0.60.0): amounts fill from the right with cents and commas,
      everywhere (decision 0030); the Gross pay field and its button stacked, a gap above the
      total; "This doesn’t add up" at the top of the review in plain numbers, and rows that go
      back to their step
- [x] Feedback from the phone (v0.61.0): the start page says up front that a paycheck is entered
      once and reused until pay changes
- [ ] **Check on the iPhone:** set up from a real stub with the keyboard up, check in, and see
      Cash flow

## Milestone 6: gentle flags

- [ ] Double charges · free trial → paid · upcoming annual charges · category drift · untagged large one-offs
- [ ] Flag on/off toggles in Settings
- [ ] Account transfers don't net to zero over a period (a statement not uploaded yet, or a mis-filed
      transaction), shown calmly with the leftover amount
- [ ] Uncategorized money in over a period (such as a deposit not filed yet), shown the same way

## Backlog

Future improvements, not scheduled.

- Shared filter model (time range, categories, accounts, months, one-offs) carried across reports
  (spec R6). Moved from milestone 4 to the backlog (user, Dec 2026); for now the user wants each
  report's own filter instead (decision 0031).
- Changing or removing the columns chosen for another bank (decision 0023), if a wrong choice
  comes up.
- Android Back closing an open sheet (decision 0024).
- Reassess rule options in the UI after a few months of usage counts (see milestone 3's usage log):
  drop "all but hand-filed" if it's picked in under about 1 in 20 rule saves; simplify rule edits to
  "count, then all or none" if edits are rare. Keep recording how each transaction was filed either way.
- Usage counts from friends' devices: once friends use the app, optionally upload the on-device usage
  counts to a server to learn usage patterns. Breaks "nothing leaves the device" (decision 0001) and
  needs a server, a CSP change and a decision record with explicit sign-off before any work. Counts
  only (never merchants, amounts or dates), off by default, opt-in per person, viewable before sending.
- Matching the bank's description in rules, and showing it on the transaction sheet (both hidden for
  now; the engine supports it). Bring back if the cleaned merchant misses real cases.
- Overhaul the Categories page: too many taps today. Make it a list you type into directly (rename
  in place, a new line adds one) instead of opening sheets, and let sub-categories move to another
  category.
- Revisit rule clashes ("newest saved rule wins, warn and confirm") after using it for a while:
  check it's predictable in practice.
- AI-suggested rules from patterns in descriptions and amounts (e.g. "these 12 look like your
  rent"). Sending descriptions or amounts goes beyond the README's "What AI sees" list, so
  either find the patterns on the device or write a new decision record with explicit sign-off first.
- RSU vests: taxes withheld in shares (never reach the bank)
- Bank sync
- Budgets
- Simulation (retirement, college, job changes)
- Partner and friends' households
- Encrypted backups
- Year-over-year change for each category on the cash flow chart (user feedback, Dec 2026).
- More than one saved view per report (user feedback, Dec 2026). Each report now keeps one
  (decision 0031); outliers can be tagged One-off and left out.
- Reports: family costs, what matters, quarterly notes
- More flags
- Custom domain (decision 0009)
- Consider Anthropic's official TypeScript SDK for the AI request instead of plain fetch. It's typed,
  retries and keeps up with API changes, but pulls in 3 more packages (webhooks, JSON schema types,
  OpenTelemetry) that would run next to the data and key. Chose fetch for now (Dec 2026); revisit
  if the request grows (streaming, tools) or the SDK drops its dependencies.
- **AI proxy:** a stateless Cloudflare Worker holding the key and enforcing a fixed request shape;
  closes the exfiltration risks in decision 0008
- **Security audit** by a strong model (e.g. Fable) once AI categorizing ships: CSP, dependencies, the AI
  module and decision 0008's safeguards. Include whether the API key is stored the best way a PWA
  can. Today it sits in IndexedDB, readable by any script on the origin; encrypting it there adds
  little. The candidate upgrade: encrypt it with a passkey (WebAuthn PRF), so Face ID unlocks it.

## Known issues

- `npm audit` reports moderate advisories in `glob`/`minimatch`, pulled in by
  `vite-plugin-pwa` → `workbox-build`. Build-time only; nothing ships to the device.
  CI audits runtime dependencies only.
