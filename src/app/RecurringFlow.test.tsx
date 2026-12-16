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

  it('follows a price change, tells apart subscriptions at one merchant, and names them', async () => {
    const monthlyOn = (dayOf: number, from: number, to: number, what: string, amount: string) =>
      Array.from({ length: to - from + 1 }, (_, i) => [day(from + i, dayOf), what, amount]);
    const rows = [
      ...monthlyOn(5, 1, 12, 'APPLE', '-2.99'),
      ...monthlyOn(20, 1, 11, 'APPLE', '-10.99'),
      [day(9, 20), 'APPLE', '-0.99'],
      [day(11, 1), 'APPLE', '-0.99'],
      ...monthlyOn(1, 2, 11, 'HOME LOAN', '-3600.00'),
      [day(6, 15), 'HOME LOAN', '-500.00'],
      [day(12, 1), 'HOME LOAN', '-3678.00'],
    ];
    const file = [
      'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
      ...rows
        .sort((a, b) => (b[0] ?? '').localeCompare(a[0] ?? ''))
        .map(
          ([date, what, amount]) =>
            `DEBIT,${String(date)},"${String(what)}",${String(amount)},DEBIT_CARD,100.00,,`,
        ),
    ].join('\n');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([file], 'Chase0001_Activity20260101_20261231_20261212.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions$/ }));
    await screen.findByText(/^Added \d+ transactions\.$/);
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Recurring' }));

    const card = 'Chase checking ••0001';
    const section = () => screen.getByRole('region', { name: 'Uncategorized' });
    await user.click(within(section()).getByRole('button', { name: 'Uncategorized' }));
    const listed = () =>
      within(section())
        .getAllByRole('button', { pressed: false })
        .map((b) => b.textContent);
    expect(listed()).toEqual([
      `Home Loan$3,678.00Monthly · ${card} · $44,136 a year`,
      `Apple$10.99Monthly · ${card} · $132 a year`,
      `Apple$2.99Monthly · ${card} · $36 a year`,
    ]);

    // The earlier price is in its details.
    await user.click(within(section()).getByRole('button', { name: /^Home Loan/ }));
    const loan = screen.getByRole('region', { name: 'Home Loan details' });
    expect(loan).toHaveTextContent('NextJan 1, 2027');
    expect(loan).toHaveTextContent('Pricewas $3,600 until Nov 2026');
    await user.click(within(section()).getByRole('button', { name: /^Home Loan/, pressed: true }));

    // One of several at a merchant can be named.
    await user.click(within(section()).getByRole('button', { name: /^Apple\$2\.99/ }));
    const details = screen.getByRole('region', { name: 'Apple details' });
    await user.type(within(details).getByRole('textbox', { name: 'Name' }), 'iCloud');
    await user.tab();
    await waitFor(() => {
      expect(
        within(section()).getByRole('button', { pressed: true, name: /^Apple · iCloud/ }),
      ).toHaveTextContent(`Apple · iCloud$2.99Monthly · ${card} · $36 a year`);
    });

    // Missing one? checks each amount on its own, and makes one recurring.
    await user.click(screen.getByRole('button', { name: 'Missing one?' }));
    const sheet = screen.getByRole('dialog', { name: 'Missing one?' });
    await user.type(within(sheet).getByRole('searchbox', { name: 'Merchant' }), 'apple');
    await user.click(within(sheet).getByRole('button', { name: /^Apple/ }));
    const amounts = within(sheet).getByRole('list', { name: 'Amounts' });
    expect(
      within(amounts)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      '$2.99 · iCloudIn RecurringMonthly · 12 charges',
      '$10.99In RecurringMonthly · 11 charges',
      '$0.99Not found2 chargesMake recurring',
    ]);
    await user.click(within(amounts).getByRole('button', { name: 'Make recurring' }));
    await waitFor(() => {
      expect(listed()).toContain(`Apple$0.99Monthly · ${card} · $12 a year`);
    });
  });

  it('shows one a card pays back as reimbursed, net of it', async () => {
    const lines = Array.from({ length: 11 }, (_, i) => [
      [day(i + 1, 5), 'UBER *ONE MEMBERSHIP', '-9.99', 'DEBIT'],
      [day(i + 1, 7), 'UBER ONE CARD CREDIT', '9.99', 'CREDIT'],
    ]).flat();
    const file = [
      'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
      ...lines
        .sort((a, b) => (b[0] ?? '').localeCompare(a[0] ?? ''))
        .map(
          ([date, what, amount, kind]) =>
            `${String(kind)},${String(date)},"${String(what)}",${String(amount)},ACH,100.00,,`,
        ),
    ].join('\n');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([file], 'Chase0001_Activity20260101_20261231_20261212.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions$/ }));
    await screen.findByText(/^Added \d+ transactions\.$/);
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Recurring' }));

    expect(document.querySelector('.flow-stats')).toHaveTextContent('Per month$0Per year$0');
    const section = screen.getByRole('region', { name: 'Uncategorized' });
    await user.click(within(section).getByRole('button', { name: 'Uncategorized' }));
    // Marked next to its name, here and in Next 30 days.
    const row = within(section).getByRole('button', { name: /^Uber One/ });
    expect(row).toHaveTextContent(
      'Uber Onereimbursed$9.99Monthly · Chase checking ••0001 · $0 a year',
    );
    expect(screen.getByRole('region', { name: 'Next 30 days' })).toHaveTextContent(
      '5JanUber Onereimbursed$9.99Monthly · Chase checking ••0001',
    );
    await user.click(row);
    const details = screen.getByRole('region', { name: 'Uber One details' });
    expect(details).toHaveTextContent('This year$0');
    expect(details).toHaveTextContent('Paid back$9.99');
  });
});
