import { screen, waitFor } from '@testing-library/react';

/**
 * A page's heading once the page has loaded: while it loads, the heading shows over grey
 * shapes in a section marked busy (Loading.tsx), so the heading alone doesn't mean it's ready.
 */
export function loadedPage(name: string | RegExp): Promise<HTMLElement> {
  return waitFor(() => {
    const heading = screen.getByRole('heading', { name, level: 1 });
    if (heading.closest('[aria-busy="true"]')) throw new Error(`${String(name)} is still loading`);
    return heading;
  });
}
