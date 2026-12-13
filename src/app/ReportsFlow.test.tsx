import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import chaseCheckingCsv from '../import/fixtures/chase-checking.csv?raw';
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

// Each row's name, amount and share, leaving out rows opened under it.
const rows = (name: string) =>
  [
    ...screen
      .getByRole('list', { name })
      .querySelectorAll(':scope > li > .breakdown-item > .breakdown-row'),
  ].map((row) =>
    [...row.querySelectorAll('span')]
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

    // The arrow opens a category's sub-categories in place.
    const arrow = screen.getByRole('button', { name: 'Sub-categories of Food & Dining' });
    expect(arrow).toHaveAttribute('aria-expanded', 'false');
    await user.click(arrow);
    expect(arrow).toHaveAttribute('aria-expanded', 'true');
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

    // The report is as it was left, and a category opens all its transactions.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    expect(
      await screen.findByRole('button', { name: 'Sub-categories of Food & Dining' }),
    ).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Groceries, Restaurants & Bars and 1 more · Dec 1, 2026 – Dec 31, 2026',
    );
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('3 transactions');
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await screen.findByRole('heading', { name: 'December 2026' });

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
    // Only the cards are imported, so their payments came in uncategorized: negative spending,
    // marked to check, which brings the total down.
    expect(screen.getByText('-$1,646.91')).toBeVisible();
    expect(rows('Categories')).toEqual([
      ['Travel & Lifestyle', '$15.49', '100%'],
      ['Uncategorized', '-$1,662.40', '⚠ Check this'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Year' }));
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.getByText('-$1,336.21')).toBeVisible();
    expect(rows('Categories').map(([name]) => name)).toEqual([
      'Food & Dining',
      'Travel & Lifestyle',
      'Uncategorized',
    ]);

    // Uncategorized goes straight to its transactions.
    await user.click(screen.getByRole('button', { name: /^Uncategorized/ }));
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Uncategorized · Jan 1, 2026 – Dec 31, 2026',
    );
  });
});

describe('cash flow', () => {
  it('shows where money came from and went, and opens what’s behind each box', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
      new File([chaseCheckingCsv], 'Chase0001_Activity20261101_20261130_20261209.CSV'),
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions$/ }));
    await screen.findByText(/^Added \d+ transactions\.$/);
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
    const sheet = screen.getByRole('dialog');
    await user.click(within(sheet).getByRole('button', { name: 'Category: Uncategorized' }));
    await user.type(
      await screen.findByRole('searchbox', { name: 'Search categories' }),
      'paychecks',
    );
    const results = screen.getByRole('list', { name: 'Results' });
    await user.click(within(results).getAllByRole('button')[0] ?? results);
    const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
    await user.click(within(offer).getByRole('button', { name: 'Not now' }));
    await screen.findByRole('button', { name: /^Acme Corp Payroll.*Paychecks/ });

    // November: the paycheck, what was spent, and what was left.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Cash flow' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    const boxes = () =>
      within(screen.getByRole('group', { name: 'Cash flow' }))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'));
    // The card payments came in uncategorized and outweigh what went out uncategorized, so
    // Uncategorized is negative spending, on the money-in side, marked to check.
    expect(boxes()).toEqual([
      'Paychecks, $4,500, 100%',
      'Uncategorized, -$20, <1%, check this',
      'Expenses, $15, <1%',
      'Left over, $4,505, 100%',
    ]);
    expect(document.querySelector('.flow-stats')).toHaveTextContent('In$4,500Spent-$5Kept100%');
    await user.click(screen.getByRole('button', { name: /^Uncategorized, / }));
    expect(screen.getByRole('region', { name: 'Selected' })).toHaveTextContent(
      'More came in than went out here.',
    );

    // December has no income yet: what was spent came from savings.
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(boxes()[0]).toMatch(/^From savings, /);

    // The year: split Expenses into categories, a category into sub-categories, and open
    // its transactions.
    await user.click(screen.getByRole('button', { name: 'Year' }));
    await user.click(screen.getByRole('button', { name: /^Expenses, / }));
    await user.click(
      within(screen.getByRole('region', { name: 'Selected' })).getByRole('button', {
        name: 'Split into categories',
      }),
    );
    const food = screen.getByRole('button', { name: /^Expenses: Food & Dining, / });
    await user.click(food);
    expect(food).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByRole('region', { name: 'Selected' });
    expect(detail).toHaveTextContent('Food & Dining');
    await user.click(within(detail).getByRole('button', { name: 'Split into sub-categories' }));
    expect(boxes()).toContain('Food & Dining: Groceries, $168, 4%');
    await user.click(screen.getByRole('button', { name: /^Food & Dining: Groceries, / }));
    await user.click(
      within(screen.getByRole('region', { name: 'Selected' })).getByRole('button', {
        name: 'See transactions',
      }),
    );
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Groceries · Jan 1, 2026 – Dec 31, 2026',
    );

    // Back on the report, the split is kept until it's put back together.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: /^Food & Dining: Groceries, / }));
    await user.click(screen.getByRole('button', { name: 'Put Food & Dining back together' }));
    await user.click(screen.getByRole('button', { name: /^Expenses: Food & Dining, / }));
    await user.click(screen.getByRole('button', { name: 'Put Expenses back together' }));
    expect(screen.getByRole('button', { name: /^Expenses, / })).toBeVisible();
  });
});
