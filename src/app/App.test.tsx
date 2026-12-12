import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

describe('App', () => {
  it('opens storage, then shows home with build version and storage status', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Monarchy' })).toBeInTheDocument();
    expect(screen.getByTestId('version')).toHaveTextContent(/^v\d+\.\d+\.\d+ · \w+/);
    // jsdom has no StorageManager.persist
    expect(await screen.findByTestId('persistence')).toHaveTextContent('not supported');
  });

  it('has Accounts, Transactions, Reports and Settings tabs, with Categories inside Settings', async () => {
    render(<App />);
    const tabs = await screen.findByRole('navigation', { name: 'Sections' });
    expect(
      within(tabs)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Accounts', 'Transactions', 'Reports', 'Settings']);
    await userEvent.click(within(tabs).getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Categories and rules' }));
    expect(await screen.findByText('Food & Dining')).toBeInTheDocument();
    expect(screen.getByText('College Savings (529)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Settings' }));
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  it('says so plainly when storage can’t open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = globalThis.indexedDB;
    // @ts-expect-error simulating a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      render(<App />);
      expect(await screen.findByRole('alert')).toHaveTextContent('Can’t open storage');
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    } finally {
      globalThis.indexedDB = original;
    }
  });
});
