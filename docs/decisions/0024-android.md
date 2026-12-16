# 0024. Android

**Status:** Accepted (2026-12-16). The user asked for Android support for the MVP to share with
a friend.

## Context

Monarchy was built and checked on an iPhone. On Android, Chrome installs web apps from its own
prompt or its menu, and its storage is shared between the browser tab and the installed app.
Android also has a system Back gesture and button. In a web app, Back goes back in the page's
history, so with no history entries it closes Monarchy, even with a page open on top.

## Decision

- **System Back closes the top page**, as the back link and the swipe do. Monarchy adds a
  history entry for each page open in the tab showing, and takes entries off when pages close
  in the app (`useHistoryBack`). It's off on iPhones, which have no system Back. Safari's own
  back swipe in a browser tab would also fight the app's swipe there.
- **Install:** Chrome's install offer becomes an Install button on the Accounts card
  (decision 0022). Without an offer, the card gives the browser menu steps.
- **Tests:** Playwright runs on an emulated Pixel 7 in Chromium as well as the iPhone projects.
  `android.spec.ts` covers Back and the install card. The iPhone-only checks in `ios.spec.ts`
  don't run there.

## Consequences

- Back on an open sheet still goes back a page rather than closing the sheet. If that bothers
  Android users, sheets get a history entry too.
- Nothing else is Android-specific: the layout, the sizes and the storage request are the same.
