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

    // Sections start closed, each saying what it has ticked: everything, to start.
    // (AI is off, so the bank's categories filed the Chase rows.)
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const section = (name: RegExp) => within(sheet()).getByRole('button', { name });
    expect(section(/^Dates Any$/)).toHaveAttribute('aria-expanded', 'false');
    expect(section(/^Accounts All$/)).toHaveAttribute('aria-expanded', 'false');
    expect(section(/^Categories All$/)).toHaveAttribute('aria-expanded', 'false');
    expect(within(sheet()).queryByRole('checkbox')).toBeNull();
    expect(show(11)).toBeVisible();

    // Categories open to one row per category; sub-categories open under it.
    await user.click(section(/^Categories/));
    const categories = () => within(sheet()).getByRole('group', { name: 'Categories' });
    expect(box('Food & Dining')).toBeChecked();
    expect(within(sheet()).queryByRole('checkbox', { name: 'Groceries' })).toBeNull();
    await user.click(
      within(sheet()).getByRole('button', { name: 'Sub-categories of Food & Dining' }),
    );
    expect(box('Groceries')).toBeChecked();
    expect(box('Uncategorized')).toBeChecked();

    // None, All, then None and one sub-category.
    await user.click(within(categories()).getByRole('button', { name: 'None' }));
    expect(box('Groceries')).not.toBeChecked();
    expect(section(/^Categories None$/)).toBeVisible();
    expect(show(0)).toBeVisible();
    await user.click(within(categories()).getByRole('button', { name: 'All' }));
    expect(show(11)).toBeVisible();
    await user.click(within(categories()).getByRole('button', { name: 'None' }));
    await user.click(box('Groceries'));
    expect(section(/^Categories Groceries$/)).toBeVisible();
    expect(within(categories()).getByText('1 of 3')).toBeVisible();
    await user.click(show(2));
    // The button counts what's filtered; the line under it says what's left, not what the
    // filter is.
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeVisible();
    const line = screen.getByRole('status', { name: 'Filter' });
    expect(within(line).getByText('2 transactions · -$168.20')).toBeVisible();
    expect(line).not.toHaveTextContent('Groceries');
    expect(merchants()).toEqual(["Trader Joe's", "Trader Joe's"]);

    // Still on after visiting another tab.
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(await screen.findByRole('button', { name: 'Filter · 1' })).toBeVisible();
    expect(merchants()).toEqual(["Trader Joe's", "Trader Joe's"]);

    // A whole category, plus uncategorized, one account, and dates.
    await user.click(screen.getByRole('button', { name: 'Filter · 1' }));
    expect(section(/^Categories Groceries$/)).toHaveAttribute('aria-expanded', 'false');
    await user.click(section(/^Categories/));
    expect(box('Food & Dining')).toHaveAttribute('aria-checked', 'mixed');
    await user.click(box('Food & Dining'));
    await user.click(
      within(sheet()).getByRole('button', { name: 'Sub-categories of Food & Dining' }),
    );
    expect(box('Coffee Shops')).toBeChecked();
    await user.click(box('Uncategorized'));
    expect(section(/^Categories 4 of \d+$/)).toBeVisible();
    expect(show(9)).toBeVisible();
    await user.click(section(/^Accounts/));
    const accounts = within(sheet()).getByRole('group', { name: 'Accounts' });
    await user.click(within(accounts).getByRole('button', { name: 'None' }));
    expect(show(0)).toBeVisible();
    await user.click(within(accounts).getByRole('button', { name: 'All' }));
    await user.click(box('Amex card'));
    expect(section(/^Accounts Chase card ••1234$/)).toBeVisible();
    expect(show(4)).toBeVisible();

    await user.click(section(/^Dates/));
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
    expect(section(/^Dates Dec 1, 2026 – Dec 31, 2026$/)).toBeVisible();
    await user.click(show(3));
    // Food & Dining whole, Uncategorized, one account and the dates.
    expect(screen.getByRole('button', { name: 'Filter · 4' })).toBeVisible();
    expect(merchants()).toEqual(['Blue Bottle Coffee', "Trader Joe's", "Trader Joe's"]);

    // Clear shows everything again.
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('status', { name: 'Filter' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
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

describe('searching transactions', () => {
  it('finds merchants and bank descriptions as you type, together with the filter', async () => {
    const user = await importBoth();
    const search = screen.getByRole('searchbox', { name: 'Search transactions' });
    expect(search).toHaveAttribute('placeholder', 'Search merchants and descriptions');

    // The cleaned name, or the bank's own text.
    await user.type(search, 'trader');
    expect(merchants()).toEqual(["Trader Joe's", "Trader Joe's"]);
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('2 transactions');
    await user.clear(search);
    await user.type(search, 'help.uber');
    expect(merchants()).toEqual(['Uber']);

    // Nothing matches.
    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByText('No transactions match.')).toBeVisible();

    // Kept across tabs, like the filter.
    await user.clear(search);
    await user.type(search, 'netflix');
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(await screen.findByRole('searchbox', { name: 'Search transactions' })).toHaveValue(
      'netflix',
    );
    expect(merchants()).toEqual(['Netflix']);
  });
});
