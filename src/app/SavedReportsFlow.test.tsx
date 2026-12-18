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

const save = () => screen.getByRole('button', { name: 'Save' });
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
    await screen.findByRole('heading', { name: 'December 2026' });

    // Nothing to save until something changes.
    expect(save()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter' });
    await user.click(within(sheet).getByRole('button', { name: /^Accounts/ }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Amex card' }));
    await user.click(within(sheet).getByRole('button', { name: /^Show \d+ transactions?$/ }));
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('Chase card ••1234');
    expect(save()).toBeEnabled();
    await user.click(save());
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();

    // Cash flow has its own filter.
    await user.click(report('Cash flow'));
    expect(screen.queryByRole('status', { name: 'Filter' })).toBeNull();
    expect(save()).toBeDisabled();
    await user.click(report('Spending'));
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent('Chase card ••1234');

    // The period counts too, and Clear differs from what's saved.
    await user.click(
      within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: 'Year' }),
    );
    expect(save()).toBeEnabled();
    await user.click(
      within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: 'Month' }),
    );
    expect(save()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(save()).toBeEnabled();

    // Opening the app again starts from what was saved.
    unmount();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Reports' }));
    await screen.findByRole('heading', { name: 'December 2026' });
    expect(await screen.findByRole('status', { name: 'Filter' })).toHaveTextContent(
      'Chase card ••1234',
    );
    expect(save()).toBeDisabled();
  });
});
