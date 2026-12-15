import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

// Scrambled checking rows, newest first as Chase exports them.
const day = (month: number, d: number) =>
  `${String(month).padStart(2, '0')}/${String(d).padStart(2, '0')}/2026`;
const rows = [
  ...Array.from({ length: 12 }, (_, i) => [day(12 - i, 3), 'STREAMFLIX', '-15.49']),
  // Every week from Oct 27 to Dec 8.
  ...Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 9, 27 + i * 7));
    return [day(date.getUTCMonth() + 1, date.getUTCDate()), 'HOME COOK', '-200.00'];
  }),
  [day(11, 5), 'PARK GARAGE', '-40.00'],
  [day(10, 5), 'PARK GARAGE', '-40.00'],
];
const csv = [
  'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
  ...rows
    .sort((a, b) => (b[0] ?? '').localeCompare(a[0] ?? ''))
    .map(
      ([date, what, amount]) =>
        `DEBIT,${String(date)},"${String(what)}",${String(amount)},DEBIT_CARD,100.00,,`,
    ),
].join('\n');

describe('recurring', () => {
  it('lists what charges on a schedule, asks about unclear ones, and forgets one you reject', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([csv], 'Chase0001_Activity20260101_20261231_20261212.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions$/ }));
    await screen.findByText(/^Added \d+ transactions\.$/);

    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Recurring' }));
    expect(screen.queryByRole('button', { name: 'Previous year' })).toBeNull();
    expect(document.querySelector('.flow-stats')).toHaveTextContent('Per month$882Per year$10,586');

    // Two charges aren't enough to be sure: asked once.
    const asked = screen.getByRole('region', { name: 'Look recurring' });
    expect(asked).toHaveTextContent('1 more looks recurring');
    expect(asked).toHaveTextContent('Park Garage$40.00Monthly · 2 charges since Oct');
    await user.click(within(asked).getByRole('button', { name: 'Recurring' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Look recurring' })).toBeNull();
    });

    const subscriptions = screen.getByRole('list', { name: 'Subscriptions' });
    expect(
      within(subscriptions)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      'Home Cook$200.00Weekly · $10,400 a year',
      'Park Garage$40.00Monthly · $480 a year',
      'Streamflix$15.49Monthly · $186 a year',
    ]);
    expect(screen.getByRole('list', { name: 'Next 30 days' })).toHaveTextContent(
      'Home Cook$200.00Dec 15 · Weekly',
    );

    // A row opens its details and charges in place; Not recurring takes it off.
    await user.click(within(subscriptions).getByRole('button', { name: /^Streamflix/ }));
    const details = screen.getByRole('region', { name: 'Streamflix details' });
    expect(details).toHaveTextContent('EveryMonth, around the 3rd');
    expect(details).toHaveTextContent('SinceJan 2026');
    expect(details).toHaveTextContent('This year$186');
    expect(within(details).getAllByRole('list', { name: 'Transactions' }).length).toBeGreaterThan(
      0,
    );
    await user.click(within(details).getByRole('button', { name: 'Not recurring' }));
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Subscriptions' })).not.toHaveTextContent(
        'Streamflix',
      );
    });
  });
});
