import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

async function importBoth() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Import statements' }));
  await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
    new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
  ]);
  await user.click(await screen.findByRole('button', { name: 'Import 11 transactions' }));
  await screen.findByText('Added 11 transactions.');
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
  it('filters by category, account and dates, keeps it across tabs, and sorts by amount', async () => {
    const user = await importBoth();
    const sheet = () => screen.getByRole('dialog', { name: 'Filter' });
    const box = (name: string) => within(sheet()).getByRole('checkbox', { name });
    const show = (n: number) =>
      within(sheet()).getByRole('button', {
        name: `Show ${String(n)} transaction${n === 1 ? '' : 's'}`,
      });

    // Everything is ticked to start. None, then one sub-category.
    // (AI is off, so the bank's categories filed the Chase rows.)
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    expect(box('Groceries')).toBeChecked();
    expect(box('Uncategorized')).toBeChecked();
    expect(box('Amex card')).toBeChecked();
    expect(show(11)).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'None' }));
    expect(box('Groceries')).not.toBeChecked();
    expect(show(0)).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'All' }));
    expect(show(11)).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'None' }));
    await user.click(box('Groceries'));
    await user.click(show(2));
    const line = screen.getByRole('status', { name: 'Filter' });
    expect(line).toHaveTextContent('Groceries');
    expect(line).toHaveTextContent('2 transactions · -$168.20');
    expect(merchants()).toEqual(["Trader Joe's", "Trader Joe's"]);

    // Still on after visiting another tab.
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent('Groceries');

    // A whole category, plus uncategorized, one account, and dates.
    await user.click(screen.getByRole('button', { name: 'Filter (on)' }));
    expect(box('Food & Dining')).toHaveAttribute('aria-checked', 'mixed');
    await user.click(box('Food & Dining'));
    expect(box('Coffee Shops')).toBeChecked();
    await user.click(box('Uncategorized'));
    expect(show(9)).toBeVisible();
    await user.click(box('Amex card'));
    expect(show(4)).toBeVisible();

    const from = within(sheet()).getByLabelText('From');
    const to = within(sheet()).getByLabelText('To');
    fireEvent.change(from, { target: { value: '2026-12-05' } });
    fireEvent.change(to, { target: { value: '2026-12-01' } });
    expect(within(sheet()).getByRole('alert')).toHaveTextContent(
      'The start date is after the end date.',
    );
    expect(show(0)).toBeDisabled();
    fireEvent.change(from, { target: { value: '2026-12-01' } });
    fireEvent.change(to, { target: { value: '2026-12-31' } });
    await user.click(show(3));
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Groceries, Restaurants & Bars and 2 more · Chase card ••1234 · Dec 1, 2026 – Dec 31, 2026',
    );
    expect(merchants()).toEqual(['Blue Bottle Coffee', "Trader Joe's", "Trader Joe's"]);

    // Clear shows everything again.
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('status', { name: 'Filter' })).toBeNull();
    expect(merchants()).toHaveLength(11);

    // Sorted by amount: one list, no months.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Largest amount');
    expect(merchants().slice(0, 3)).toEqual([
      'Automatic Payment - Thank',
      'Autopay Payment - Thank You',
      'Delta Air Lines',
    ]);
    expect(screen.queryByRole('heading', { name: 'December 2026' })).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'Oldest first');
    expect(merchants()[0]).toBe('Target');
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
  });
});
