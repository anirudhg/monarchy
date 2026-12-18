import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import chaseCheckingCsv from '../import/fixtures/chase-checking.csv?raw';
import { App } from './App';
import { loadedPage } from '../test/loaded';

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

// A finger moving across `element` through these points, then lifting. Says, for each move,
// whether the page was left to scroll.
const swipe = (element: Element, points: readonly [number, number][]) => {
  const [first, ...rest] = points;
  if (!first) return [];
  fireEvent.touchStart(element, { touches: [{ clientX: first[0], clientY: first[1] }] });
  const scrolled = rest.map(([clientX, clientY]) =>
    fireEvent.touchMove(element, { touches: [{ clientX, clientY }] }),
  );
  fireEvent.touchEnd(element, { touches: [] });
  return scrolled;
};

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
    await user.click(await screen.findByRole('button', { name: 'Spending' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeVisible();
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

    // A sub-category shows its transactions for the month right under it, on this page.
    const groceries = screen.getByRole('button', { name: /^Groceries/ });
    await user.click(groceries);
    expect(groceries).toHaveAttribute('aria-pressed', 'true');
    const listed = (name: string) => screen.getByRole('region', { name: `${name} transactions` });
    expect(
      within(listed('Groceries'))
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['December 2026']);
    expect(
      within(listed('Groceries')).getAllByRole('button', { name: /· Groceries$/ }),
    ).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Back to Reports' })).toBeNull();
    // Tapping it again closes it.
    await user.click(groceries);
    expect(groceries).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('region', { name: 'Groceries transactions' })).toBeNull();

    // A category shows all of its transactions, one list at a time, and a row opens in place.
    await user.click(groceries);
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    expect(screen.queryByRole('region', { name: 'Groceries transactions' })).toBeNull();
    // Rows read merchant, amount, then date · account · category.
    const food = within(listed('Food & Dining')).getAllByRole('button', { name: / · / });
    expect(food).toHaveLength(3);
    await user.click(food[0] ?? document.body);
    expect(screen.getByRole('dialog')).toBeVisible();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: 'December 2026', level: 2 })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    // The Transactions tab keeps its own filter.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await loadedPage('Transactions');
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Spending' }));

    // Only one account.
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter' });
    expect(within(sheet).queryByRole('button', { name: /^Dates/ })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: /^Accounts/ }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Amex card' }));
    await user.click(within(sheet).getByRole('button', { name: /^Show \d+ transactions?$/ }));
    // The button counts what's filtered; there's no line spelling it out.
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeVisible();
    expect(screen.queryByRole('status', { name: 'Filter' })).toBeNull();
    expect(rows('Categories').map(([name]) => name)).toEqual(['Food & Dining']);
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();

    // Last month, then the whole year.
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
    // Only the cards are imported, so their payments came in uncategorized: negative spending,
    // which brings the total down.
    expect(screen.getByText('-$1,646.91')).toBeVisible();
    expect(rows('Categories')).toEqual([
      ['Travel & Lifestyle', '$15.49', '100%'],
      ['Uncategorized', '-$1,662.40'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Year' }));
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.getByText('-$1,336.21')).toBeVisible();
    expect(rows('Categories').map(([name]) => name)).toEqual([
      'Food & Dining',
      'Travel & Lifestyle',
      'Uncategorized',
    ]);

    // Uncategorized lists its transactions for the year.
    const before = rows('Categories').find(([name]) => name === 'Uncategorized')?.[1];
    await user.click(screen.getByRole('button', { name: /^Uncategorized/ }));
    const uncategorized = within(listed('Uncategorized'));
    expect(uncategorized.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'December 2026',
      'November 2026',
    ]);

    // Categorizing one there shows in the report at once.
    await user.click(
      uncategorized.getAllByRole('button', { name: /· Uncategorized$/ })[0] ?? document.body,
    );
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Category: Uncategorized' }),
    );
    await user.type(
      await screen.findByRole('searchbox', { name: 'Search categories' }),
      'groceries',
    );
    const results = screen.getByRole('list', { name: 'Results' });
    await user.click(within(results).getAllByRole('button')[0] ?? results);
    // The sheet stays open after a pick, with the rule offer in it.
    const offer = await screen.findByRole('region', { name: 'Make a rule from this?' });
    await user.click(within(offer).getByRole('button', { name: 'Not now' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => {
      expect(rows('Categories').find(([name]) => name === 'Uncategorized')?.[1]).not.toBe(before);
    });
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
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
    // The sheet stays open after a pick, with the rule offer in it.
    const offer = await screen.findByRole('region', { name: 'Make a rule from this?' });
    await user.click(within(offer).getByRole('button', { name: 'Not now' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await screen.findByRole('button', { name: /^Acme Corp Payroll.*Paychecks/ });

    // November: the paycheck, what was spent, and what was left.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    // Reports opens on cash flow, which starts on the year; Spending starts on the month, each
    // keeping its own choice.
    expect(await screen.findByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Year' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Spending' }));
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Cash flow' }));
    await user.click(screen.getByRole('button', { name: 'Month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    const boxes = () =>
      within(screen.getByRole('group', { name: 'Cash flow' }))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'));
    // The card payments came in uncategorized and outweigh what went out uncategorized, so
    // Uncategorized is negative spending, on the money-in side. Expenses flows on into its
    // categories.
    expect(boxes()).toEqual([
      'Paychecks, $4,500, 100%',
      'Uncategorized, -$20, <1%',
      'Expenses, $15, <1%',
      'Left over, $4,505, 100%',
      // A category is a share of expenses, not of all money out.
      'Travel & Lifestyle, $15, 100%',
    ]);
    // Money out shows its share under its amount, clear of the third column; a category, beside
    // it. No totals line above the chart.
    const label = (name: RegExp) =>
      [...(screen.getByRole('button', { name }).querySelector('.flow-label')?.children ?? [])].map(
        (line) => line.textContent,
      );
    expect(label(/^Expenses, /)).toEqual(['Expenses', '$15', '<1%']);
    expect(label(/^Left over, /)).toEqual(['Left over', '$4,505', '100%']);
    expect(label(/^Travel & Lifestyle, /)).toEqual(['Travel & Life…', '$15 · 100%']);
    expect(document.querySelector('.flow-stats')).toBeNull();

    // December has no income yet: what was spent came from savings.
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(boxes()[0]).toMatch(/^Deficit, /);

    // The year: split a category into sub-categories, and open its transactions. Spending
    // stays on its month, showing the same time.
    await user.click(screen.getByRole('button', { name: 'Year' }));
    await user.click(screen.getByRole('button', { name: 'Spending' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cash flow' }));
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    const food = screen.getByRole('button', { name: /^Food & Dining, / });
    await user.click(food);
    expect(food).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByRole('region', { name: 'Selected' });
    expect(detail).toHaveTextContent('Food & Dining$174.45 · 11% of expenses');
    await user.click(within(detail).getByRole('button', { name: 'Split' }));
    expect(boxes()).toContain('Food & Dining: Groceries, $168, 11%');
    // What it split into stays lit, and the rest darkens, until a box is picked.
    const split = boxes().filter((name) => name?.startsWith('Food & Dining: ')).length;
    expect(split).toBeGreaterThan(1);
    expect(document.querySelectorAll('.flow-band.picked')).toHaveLength(split);
    expect(document.querySelectorAll('.flow-band:not(.picked)')).toHaveLength(
      document.querySelectorAll('.flow-band.dim').length,
    );
    expect(document.querySelectorAll('.flow-band.dim').length).toBeGreaterThan(0);
    // Their boxes and names stay bright too; the rest fade.
    expect(document.querySelectorAll('.flow-node:not(.dim)')).toHaveLength(split);
    const splitCard = screen.getByRole('region', { name: 'Selected' });
    expect(splitCard).toHaveTextContent('Food & Dining$174.45 · 11% of expenses');
    expect(within(splitCard).getByRole('button', { name: 'Combine' })).toBeVisible();
    // While something's picked, a tap anywhere on the chart puts it down: on another box...
    await user.click(screen.getByRole('button', { name: /^Food & Dining: Groceries, / }));
    expect(screen.queryByRole('region', { name: 'Selected' })).toBeNull();
    expect(document.querySelectorAll('.flow-band.picked, .flow-band.dim')).toHaveLength(0);
    // ...or between the boxes.
    await user.click(screen.getByRole('button', { name: /^Food & Dining: Groceries, / }));
    expect(document.querySelectorAll('.flow-band.picked')).toHaveLength(1);
    await user.click(screen.getByRole('group', { name: 'Cash flow' }));
    expect(screen.queryByRole('region', { name: 'Selected' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Food & Dining: Groceries, / }));
    expect(document.querySelectorAll('.flow-band.picked')).toHaveLength(1);

    // Its transactions are listed right under the chart, newest first under month headings,
    // and open in place.
    const selectedBox = screen.getByRole('region', { name: 'Selected' });
    const months = within(selectedBox)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(months.length).toBeGreaterThan(0);
    expect(months.every((m) => /^[A-Z][a-z]+ 2026$/.test(m))).toBe(true);
    const [groceries] = within(selectedBox).getAllByRole('list', { name: 'Transactions' });
    if (!groceries) throw new Error('No transactions listed');
    const rows = within(groceries).getAllByRole('button');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.textContent.includes('Groceries'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'See transactions' })).toBeNull();
    const [first] = rows;
    if (first) await user.click(first);
    expect(screen.getByRole('dialog')).toBeVisible();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Reports' })).toBeVisible();

    // An account opens its transactions as a page. Scrolling down the page stays on it;
    // swiping right goes back.
    // (Tapping the tab again closes the import page still open on it.)
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await user.click(await screen.findByRole('button', { name: /^Chase card/ }));
    const page = await loadedPage('Chase card ••1234');
    expect(
      swipe(page, [
        [100, 300],
        [104, 200],
        [110, 100],
      ]),
    ).toEqual([true, true]);
    expect(screen.getByRole('button', { name: 'Back to Accounts' })).toBeVisible();
    // A sideways swipe doesn't scroll the page up or down as it goes.
    expect(
      swipe(page, [
        [20, 300],
        [60, 305],
        [700, 340],
      ]),
    ).toEqual([false, false]);
    // Back on Cash flow, the split is as it was.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Cash flow' }));
    expect(
      await screen.findByRole('button', { name: /^Food & Dining: Groceries, / }),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Food & Dining: Groceries, / }));
    await user.click(screen.getByRole('button', { name: 'Combine' }));
    // The chart redraws once the split is saved, and shows once it has (flaky in CI otherwise).
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Food & Dining, / })).toBeVisible();
    });
  });
});

/** December alone, in the Trends list: Travel had nothing that month. */
const DECEMBER = [
  ['All spending', '$310.70'],
  ['Food & Dining', '$174.45', '56%'],
  ['Uncategorized', '$136.25', '44%'],
];

describe('trends', () => {
  it('shows a year month by month, follows a category, and shows a month in place', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 11 transactions' }));
    await screen.findByText('Added 11 transactions.');
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Trends' }));

    // Always a year.
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
    const chart = screen.getByRole('group', { name: 'Spending by month' });
    const months = () =>
      within(chart)
        .getAllByRole('button')
        .map((m) => m.getAttribute('aria-label'));
    const stats = () => [...document.querySelectorAll('.flow-stats dd')].map((d) => d.textContent);
    // Uncategorized card payments came in, so November is below zero until they're filed.
    expect(months().slice(10)).toEqual(['November 2026, -$1,647', 'December 2026, $311']);
    expect(rows('Follow')).toEqual([
      ['All spending', '-$1,336.21'],
      ['Food & Dining', '$174.45', '92%'],
      ['Travel & Lifestyle', '$15.49', '8%'],
      ['Uncategorized', '-$1,526.15'],
    ]);

    // Follow one category. December isn't over, so the average is November's.
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    expect(screen.getByRole('button', { name: /^Food & Dining/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /^All spending/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(months().slice(10)).toEqual(['November 2026, $0', 'December 2026, $174']);
    expect(stats()).toEqual(['$174', '$0']);

    // A month: the totals and the list switch to it, on this page. Nothing opens.
    const labels = () => [...document.querySelectorAll('.flow-stats dt')].map((d) => d.textContent);
    await user.click(within(chart).getByRole('button', { name: 'December 2026, $174' }));
    expect(screen.queryByRole('region', { name: 'Selected' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();
    expect(labels()).toEqual(['Food & Dining · Dec 2026', 'Per month']);
    expect(stats()).toEqual(['$174', '$0']);
    expect(rows('Follow')).toEqual(DECEMBER);

    // Following everything keeps the month.
    await user.click(screen.getByRole('button', { name: /^All spending/ }));
    expect(labels()).toEqual(['Spent · Dec 2026', 'Per month']);
    expect(stats()).toEqual(['$311', '-$1,647']);
    expect(rows('Follow')).toEqual(DECEMBER);

    // Tapping the month again goes back to the year.
    await user.click(within(chart).getByRole('button', { name: 'December 2026, $311' }));
    expect(labels()).toEqual(['Spent', 'Per month']);
    expect(rows('Follow')[0]).toEqual(['All spending', '-$1,336.21']);
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();

    // The arrow opens a category's sub-categories, as in Spending; one can be followed too.
    await user.click(screen.getByRole('button', { name: 'Sub-categories of Food & Dining' }));
    expect(rows('Food & Dining')).toEqual([
      ['Groceries', '$168.20', '96%'],
      ['Restaurants & Bars', '$6.25', '4%'],
    ]);
    const groceries = screen.getByRole('button', { name: /^Groceries/ });
    await user.click(groceries);
    expect(groceries).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Food & Dining/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(labels()).toEqual(['Groceries', 'Per month']);
    expect(months().slice(10)).toEqual(['November 2026, $0', 'December 2026, $168']);
    expect(
      within(screen.getByRole('region', { name: 'Groceries transactions' })).getAllByRole(
        'button',
        { name: / · / },
      ),
    ).toHaveLength(2);
    await user.click(groceries);
    expect(screen.getByRole('button', { name: /^All spending/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Sub-categories of Food & Dining' }));

    // A followed category lists its transactions under it: the year, or the month tapped.
    const headings = () =>
      within(screen.getByRole('region', { name: 'Uncategorized transactions' }))
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent);
    await user.click(screen.getByRole('button', { name: /^Uncategorized/ }));
    expect(headings()).toEqual(['December 2026', 'November 2026']);
    await user.click(within(chart).getByRole('button', { name: /^December 2026/ }));
    expect(headings()).toEqual(['December 2026']);
    // Tapping it again closes it and follows everything.
    await user.click(screen.getByRole('button', { name: /^Uncategorized/ }));
    expect(screen.queryByRole('region', { name: 'Uncategorized transactions' })).toBeNull();
    expect(screen.getByRole('button', { name: /^All spending/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(chart).getByRole('button', { name: /^December 2026/ }));

    // A followed category with nothing in the month stays in its list, at $0.
    await user.click(screen.getByRole('button', { name: /^Travel & Lifestyle/ }));
    await user.click(within(chart).getByRole('button', { name: 'December 2026, $0' }));
    expect(labels()).toEqual(['Travel & Lifestyle · Dec 2026', 'Per month']);
    expect(stats()[0]).toBe('$0');
    expect(rows('Follow').at(-1)).toEqual(['Travel & Lifestyle', '$0.00']);
    await user.click(screen.getByRole('button', { name: 'Previous year' }));
    expect(screen.getByText('Nothing spent in 2025.')).toBeVisible();
  });
});
