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

const save = () => screen.getByRole('button', { name: 'Save view' });
const reset = () => screen.queryByRole('button', { name: 'Reset' });
const period = (name: string) =>
  within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name });
const report = (name: string) =>
  within(screen.getByRole('group', { name: 'Report' })).getByRole('button', { name });

describe('saved report filters', () => {
  it('keeps each report’s own filter, and opens with what you saved', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 11 transactions' }));
    await screen.findByText('Added 11 transactions.');
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Spending' }));

    // Nothing to save until something changes.
    expect(save()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter' });
    await user.click(within(sheet).getByRole('button', { name: /^Accounts/ }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Amex card' }));
    await user.click(within(sheet).getByRole('button', { name: /^Show \d+ transactions?$/ }));
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeVisible();
    expect(save()).toBeEnabled();
    await user.click(save());
    expect(await screen.findByRole('button', { name: 'Save view' })).toBeDisabled();

    // Cash flow has its own filter.
    await user.click(report('Cash flow'));
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
    expect(save()).toBeDisabled();
    await user.click(report('Spending'));
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeVisible();

    // The period counts too, and Reset goes back to what's saved, not to everything.
    expect(reset()).toBeNull();
    await user.click(
      within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: 'Year' }),
    );
    expect(save()).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(period('Month')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeVisible();
    expect(save()).toBeDisabled();
    expect(reset()).toBeNull();

    // Opening the app again starts from what was saved.
    unmount();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Spending' }));
    expect(await screen.findByRole('button', { name: 'Filter · 1' })).toBeVisible();
    expect(save()).toBeDisabled();
  });

  it('opens on Cash flow, with Recurring next', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions?$/ }));
    await screen.findByText(/^Added \d+ transactions?\.$/);
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await screen.findByRole('heading', { name: '2026' });
    const group = screen.getByRole('group', { name: 'Report' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cash flow', 'Recurring', 'Spending', 'Trends']);
    expect(report('Cash flow')).toHaveAttribute('aria-pressed', 'true');
  });

  it('puts a report back as it opens with Reset', async () => {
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
    await user.click(await screen.findByRole('button', { name: 'Spending' }));
    expect(reset()).toBeNull();

    // Another year, filtered: Reset goes back to this month, unfiltered.
    await user.click(period('Year'));
    await user.click(screen.getByRole('button', { name: 'Previous year' }));
    expect(screen.getByRole('heading', { name: '2025' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter' });
    await user.click(within(sheet).getByRole('button', { name: /^Accounts/ }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Amex card' }));
    await user.click(within(sheet).getByRole('button', { name: /^Show \d+ transactions?$/ }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeVisible();
    expect(period('Month')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
    expect(reset()).toBeNull();

    // Just another month is enough to show it.
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeVisible();

    // Trends: what's followed and the month tapped go too.
    await user.click(report('Trends'));
    expect(reset()).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Food & Dining/ }));
    expect(reset()).not.toBeNull();
    const chart = screen.getByRole('group', { name: 'Spending by month' });
    await user.click(within(chart).getByRole('button', { name: /^December 2026/ }));
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: /^All spending/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect([...document.querySelectorAll('.flow-stats dt')].map((d) => d.textContent)).toEqual([
      'Spent',
      'Per month',
    ]);
    expect(reset()).toBeNull();

    // Recurring: how often counts.
    await user.click(report('Recurring'));
    expect(reset()).toBeNull();
  });
});
