import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-12T12:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

// Each row's name, amount and share: the text of its innermost parts.
const rows = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('button')
    .map((b) =>
      [...b.querySelectorAll('span')]
        .filter((part) => !part.querySelector('span') && part.textContent)
        .map((part) => part.textContent),
    );

describe('category breakdown', () => {
  it('ranks spending by category, opens sub-categories, then their transactions', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 11 transactions' }));
    await screen.findByText('Added 11 transactions.');

    // This month to start; there's no next month yet. (AI is off, so the bank filed the Chase rows.)
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    expect(await screen.findByRole('heading', { name: 'December 2026' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    expect(screen.getByText('$310.70')).toBeVisible();
    expect(rows('Categories')).toEqual([
      ['Food & Dining', '$174.45', '56%'],
      ['Uncategorized', '$136.25', '44%'],
    ]);

    // A category opens to its sub-categories.
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    expect(screen.getByRole('heading', { name: 'Food & Dining' })).toBeVisible();
    expect(rows('Food & Dining')).toEqual([
      ['Groceries', '$168.20', '96%'],
      ['Restaurants & Bars', '$6.25', '4%'],
    ]);

    // A sub-category opens its transactions for the month.
    await user.click(screen.getByRole('button', { name: /^Groceries/ }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Groceries · Dec 1, 2026 – Dec 31, 2026',
    );
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('2 transactions');

    // The report is as it was left.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    expect(await screen.findByRole('heading', { name: 'Food & Dining' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Back to All categories' }));

    // Only one account.
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter' });
    expect(within(sheet).queryByRole('button', { name: /^Dates/ })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: /^Accounts/ }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Amex card' }));
    await user.click(within(sheet).getByRole('button', { name: /^Show \d+ transactions?$/ }));
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('Chase card ••1234');
    expect(rows('Categories').map(([name]) => name)).toEqual(['Food & Dining']);
    await user.click(screen.getByRole('button', { name: 'Clear' }));

    // Last month, then the whole year.
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
    expect(screen.getByText('$428.09')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Year' }));
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.getByText('$738.79')).toBeVisible();
    expect(rows('Categories').map(([name]) => name)).toEqual([
      'Uncategorized',
      'Food & Dining',
      'Travel & Lifestyle',
    ]);

    // Uncategorized goes straight to its transactions.
    await user.click(screen.getByRole('button', { name: /^Uncategorized/ }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Uncategorized · Jan 1, 2026 – Dec 31, 2026',
    );
  });
});
