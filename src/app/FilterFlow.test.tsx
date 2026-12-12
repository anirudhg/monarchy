import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

async function importChase() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Import statements' }));
  await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
    new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
  ]);
  await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
  await screen.findByText('Added 6 transactions.');
  await user.click(screen.getByRole('button', { name: 'Transactions' }));
  await screen.findByRole('button', { name: /^Netflix/ });
  return user;
}

const merchants = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.classList.contains('tx-row'))
    .map((b) => b.querySelector('.tx-merchant')?.textContent);

describe('filtering and sorting transactions', () => {
  it('filters by category and dates, keeps the filter across tabs, and sorts by amount', async () => {
    const user = await importChase();
    const sheet = () => screen.getByRole('dialog', { name: 'Filter' });

    // One sub-category. (AI is off, so the bank's categories filed the Chase rows.)
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(within(sheet()).getByRole('checkbox', { name: 'Groceries' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Show 2 transactions' }));
    const line = screen.getByRole('status', { name: 'Filter' });
    expect(line).toHaveTextContent('Groceries');
    expect(line).toHaveTextContent('2 transactions · -$168.20');
    expect(merchants()).toEqual(["Trader Joe's", "Trader Joe's"]);

    // Still on after visiting another tab.
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent('Groceries');

    // A whole category, plus uncategorized, and dates.
    await user.click(screen.getByRole('button', { name: 'Filter (on)' }));
    const food = within(sheet()).getByRole('checkbox', { name: 'Food & Dining' });
    expect(food).toHaveAttribute('aria-checked', 'mixed');
    await user.click(food);
    expect(within(sheet()).getByRole('checkbox', { name: 'Coffee Shops' })).toBeChecked();
    await user.click(within(sheet()).getByRole('checkbox', { name: 'Uncategorized' }));
    expect(within(sheet()).getByRole('button', { name: 'Show 4 transactions' })).toBeVisible();

    const from = within(sheet()).getByLabelText('From');
    const to = within(sheet()).getByLabelText('To');
    fireEvent.change(from, { target: { value: '2026-12-05' } });
    fireEvent.change(to, { target: { value: '2026-12-01' } });
    expect(within(sheet()).getByRole('alert')).toHaveTextContent(
      'The start date is after the end date.',
    );
    expect(within(sheet()).getByRole('button', { name: 'Show 0 transactions' })).toBeDisabled();
    fireEvent.change(from, { target: { value: '2026-12-01' } });
    fireEvent.change(to, { target: { value: '2026-12-31' } });
    await user.click(within(sheet()).getByRole('button', { name: 'Show 3 transactions' }));
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Groceries, Restaurants & Bars and 2 more · Dec 1, 2026 – Dec 31, 2026',
    );
    expect(merchants()).toEqual(['Blue Bottle Coffee', "Trader Joe's", "Trader Joe's"]);

    // Clear shows everything again.
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('status', { name: 'Filter' })).toBeNull();
    expect(merchants()).toHaveLength(6);

    // Sorted by amount: one list, no months.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Largest amount');
    expect(merchants()).toEqual([
      'Automatic Payment - Thank',
      "Trader Joe's",
      "Trader Joe's",
      'Amazon',
      'Netflix',
      'Blue Bottle Coffee',
    ]);
    expect(screen.queryByRole('heading', { name: 'December 2026' })).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Oldest first');
    expect(merchants()[0]).toBe('Netflix');
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
  });
});
