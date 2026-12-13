import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom doesn't scroll; the app scrolls when it opens or leaves a page.
window.scrollTo = () => {};

// jsdom has no matchMedia: nothing matches (so motion isn't reduced).
window.matchMedia = (media: string) =>
  // Only what the app reads; jsdom has no MediaQueryList to build on.
  ({ matches: false, media }) as MediaQueryList;
