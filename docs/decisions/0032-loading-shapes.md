# 0032. Loading shapes, after 0.2 seconds

**Status:** Accepted (2026-12-18). The user's choices: a loading screen for each page, shown
only once loading takes 0.2 seconds.

## Context

While a page loaded it was blank, and while storage opened the whole app was, tab bar
included. Apple's guidance is to show something as soon as possible and make waiting feel
shorter with placeholder content ([HIG, Loading](https://developer.apple.com/design/human-interface-guidelines/loading)).
Placeholder shapes in the page's layout, rather than a spinner, are the common pattern for
content that's on its way ([Nielsen Norman Group](https://www.nngroup.com/articles/skeleton-screens/)).
On the device most loads take a few milliseconds, and shapes that flash and vanish are worse
than nothing, so they wait a moment first ([Nielsen Norman Group, response times](https://www.nngroup.com/articles/response-times-3-important-limits/)).

## Decision

- **One part, `Loading`:** grey shapes roughly where the page's content will be. Accounts shows
  2 cards; Transactions the search, a month and 6 rows; Reports the switches, a total and 5
  bars; Settings pages grouped rows; paycheck steps a field.
- **The real heading at once:** a page's heading shows while it loads, so it doesn't move when
  the content arrives. Where the heading comes from the data (Accounts, one paycheck), a shape
  holds its place.
- **After 0.2 seconds:** quicker loads just appear. The shapes fade in and pulse gently; with
  Reduce Motion on, they hold still.
- **VoiceOver hears "Loading"**; nothing on screen says it. A loading page is marked busy.
- **The tab bar shows while storage opens**, with the tab's page loading under it.

## Consequences

- A test that waits for a page's heading no longer knows the page has loaded: it waits for the
  page to stop being busy (`loadedPage` in `src/test/loaded.ts`).
- Reloading after an edit keeps the old content on screen instead (`keepPrevious`), so the
  shapes only show on a page's first load.
