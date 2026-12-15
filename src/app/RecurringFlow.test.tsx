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
  it('lists what charges on a schedule by category, asks about unclear ones, and says why one is missing', async () => {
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
    expect(asked).toHaveTextContent(
      'Park Garage$40.00Monthly · Chase checking ••0001 · 2 charges since Oct',
    );
    await user.click(within(asked).getByRole('button', { name: 'Recurring' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Look recurring' })).toBeNull();
    });

    // Next 30 days is open, with each charge due; the category sections open from their headings.
    const card = 'Chase checking ••0001';
    const next = screen.getByRole('region', { name: 'Next 30 days' });
    expect(next).toHaveTextContent('Next 30 days6 · $855');
    expect(
      within(next)
        .getAllByRole('button', { pressed: false })
        .map((b) => b.textContent),
    ).toEqual([
      `15DecHome Cook$200.00Weekly · ${card}`,
      `22DecHome Cook$200.00Weekly · ${card}`,
      `29DecHome Cook$200.00Weekly · ${card}`,
      `3JanStreamflix$15.49Monthly · ${card}`,
      `5JanHome Cook$200.00Weekly · ${card}`,
      `5JanPark Garage$40.00Monthly · ${card}`,
    ]);
    const section = () => screen.getByRole('region', { name: 'Uncategorized' });
    expect(section()).toHaveTextContent('Uncategorized3 · $11,066 a year');
    expect(within(section()).queryByRole('list')).toBeNull();
    await user.click(within(section()).getByRole('button', { name: 'Uncategorized' }));
    const rows = () =>
      within(section())
        .getAllByRole('button', { pressed: false })
        .map((b) => b.textContent);
    expect(rows()).toEqual([
      `Home Cook$200.00Weekly · ${card} · $10,400 a year`,
      `Park Garage$40.00Monthly · ${card} · $480 a year`,
      `Streamflix$15.49Monthly · ${card} · $186 a year`,
    ]);

    // How often narrows the sections, not Next 30 days.
    await user.click(screen.getByRole('button', { name: 'Other' }));
    expect(rows()).toEqual([`Home Cook$200.00Weekly · ${card} · $10,400 a year`]);
    expect(within(next).getAllByRole('listitem')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(rows()).toHaveLength(2);

    // A row opens its details and charges in place; Not recurring takes it off.
    await user.click(within(section()).getByRole('button', { name: /^Streamflix/ }));
    const details = screen.getByRole('region', { name: 'Streamflix details' });
    expect(details).toHaveTextContent('EveryMonth, around the 3rd');
    expect(details).toHaveTextContent('SinceJan 2026');
    expect(details).toHaveTextContent('This year$186');
    expect(details).toHaveTextContent(`Account${card}`);
    expect(within(details).getAllByRole('list', { name: 'Transactions' }).length).toBeGreaterThan(
      0,
    );
    await user.click(within(details).getByRole('button', { name: 'Not recurring' }));
    await waitFor(() => {
      expect(section()).not.toHaveTextContent('Streamflix');
    });

    // Missing one? says why on the phone, and can add it back.
    await user.click(screen.getByRole('button', { name: 'Missing one?' }));
    const sheet = screen.getByRole('dialog', { name: 'Missing one?' });
    await user.type(within(sheet).getByRole('searchbox', { name: 'Merchant' }), 'stream');
    await user.click(within(sheet).getByRole('button', { name: /^Streamflix/ }));
    const why = within(sheet).getByRole('region', { name: 'Streamflix' });
    expect(why).toHaveTextContent('You said it’s not recurring.');
    expect(within(why).getAllByRole('listitem')).toHaveLength(12);
    await user.click(within(why).getByRole('button', { name: 'Make recurring' }));
    await waitFor(() => {
      expect(section()).toHaveTextContent('Streamflix');
    });
  });
});
