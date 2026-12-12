import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

const sheet = () => screen.getByRole('dialog');

async function importAmex() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Import statements' }));
  await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
    new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
  ]);
  await user.click(await screen.findByRole('button', { name: 'Import 5 transactions' }));
  await screen.findByText('Added 5 transactions.');
  await user.click(await screen.findByRole('button', { name: 'Not now' }));
  await user.click(screen.getByRole('button', { name: 'Transactions' }));
  return user;
}

async function open(user: UserEvent, merchant: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${merchant}`) }));
}

/** After a pick: decline the rule and wait for the row to show the new category. */
async function noRule(user: UserEvent, merchant: string, category: string) {
  const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
  await user.click(within(offer).getByRole('button', { name: 'Not now' }));
  expect(
    await screen.findByRole('button', { name: new RegExp(`^${merchant}.*${category}`) }),
  ).toBeInTheDocument();
}

async function usage(user: UserEvent, label: string) {
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(await screen.findByText('Usage counts'));
  const row = screen.getByText(label).closest('div');
  if (!row) throw new Error(`no row ${label}`);
  return within(row).getByRole('definition').textContent;
}

describe('picking a category', () => {
  it('searches on the phone, guesses from recent picks, and browses the list', async () => {
    const user = await importAmex();

    // Search: "lyft" finds Taxi & Ride Shares. Nothing has been picked yet, so no guesses.
    await open(user, 'Uber Trip');
    expect(within(sheet()).queryByRole('group', { name: 'Suggested' })).toBeNull();
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    await user.type(within(sheet()).getByRole('searchbox', { name: 'Search categories' }), 'lyft');
    const results = within(sheet()).getByRole('list', { name: 'Results' });
    await user.click(within(results).getAllByRole('button')[0] ?? results);
    expect(await screen.findByRole('dialog', { name: 'Make a rule from this?' })).toBeVisible();
    await noRule(user, 'Uber Trip', 'Taxi & Ride Shares');

    // Guesses: a recent pick is one tap away, and saves straight away.
    await open(user, 'Target');
    const suggested = within(sheet()).getByRole('group', { name: 'Suggested' });
    await user.click(within(suggested).getByRole('button', { name: 'Taxi & Ride Shares' }));
    await noRule(user, 'Target', 'Taxi & Ride Shares');

    // Browse: the full list, grouped by category.
    await open(user, 'Delta Air Lines');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Travel & Vacation' }));
    await noRule(user, 'Delta Air Lines', 'Travel & Vacation');

    // A search with no match, then back to the transaction without picking.
    await open(user, 'Whole Foods Market');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    await user.type(within(sheet()).getByRole('searchbox'), 'zzz');
    expect(within(sheet()).getByText('No matches. Pick from the list below.')).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Back' }));
    expect(within(sheet()).getByRole('heading', { name: 'Whole Foods Market' })).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));

    // Back to uncategorized.
    await open(user, 'Target');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Taxi & Ride Shares' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Uncategorized' }));
    expect(
      await screen.findByRole('button', { name: /^Target.*Uncategorized/ }),
    ).toBeInTheDocument();

    // Counted on the phone, never what was typed.
    expect(await usage(user, 'Picked a search result')).toBe('1');
    expect(screen.getByText('…the first result').closest('div')).toHaveTextContent('1');
    expect(screen.getByText('Picked a guess').closest('div')).toHaveTextContent('1');
    expect(
      screen.getByText('Picked from the list without searching').closest('div'),
    ).toHaveTextContent('2');
    expect(screen.getByText('Searched without picking').closest('div')).toHaveTextContent('1');
  });
});
