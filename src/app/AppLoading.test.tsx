import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as DbModule from '../storage/db';
import { App } from './App';
import { SHOW_AFTER_MS } from './Loading';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

// Storage that takes its time to open.
vi.mock('../storage/db', async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return { ...actual, openMonarchyDb: () => new Promise<never>(() => {}) };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('App while storage opens', () => {
  it('shows the tab bar and the tab’s page loading, not a blank screen', () => {
    vi.useFakeTimers();
    render(<App />);
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(SHOW_AFTER_MS);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');

    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Transactions' })).toBeInTheDocument();
  });
});
