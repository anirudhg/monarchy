import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import { loadedPage } from '../test/loaded';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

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
  return user;
}

const bar = () => screen.getByRole('region', { name: 'Selected transactions' });
const tick = (user: UserEvent, merchant: string) =>
  user.click(screen.getByRole('checkbox', { name: new RegExp(`^${merchant}`) }));

/** From the bar: Category, then search for a sub-category and pick it. */
async function categorize(user: UserEvent, search: string, name: string) {
  await user.click(within(bar()).getByRole('button', { name: 'Category' }));
  const picker = await screen.findByRole('dialog', { name: 'Category' });
  await user.type(within(picker).getByRole('searchbox', { name: 'Search categories' }), search);
  await user.click(
    within(within(picker).getByRole('list', { name: 'Results' })).getByRole('button', {
      name: new RegExp(`^${name}`),
    }),
  );
}

describe('selecting transactions', () => {
  it('categorizes and tags several at once on Transactions', async () => {
    const user = await importAmex();
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await loadedPage('Transactions');

    await user.click(screen.getByRole('button', { name: 'Select' }));
    // Filter and Sort stay; Done is in the bar, always in reach.
    expect(screen.getByRole('button', { name: 'Filter' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Done' })).toBeVisible();
    // A tap ticks a row instead of opening it.
    await tick(user, 'Uber');
    await tick(user, 'Delta');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(bar()).getByRole('status')).toHaveTextContent('2 selected');

    await categorize(user, 'shopping', 'Shopping');
    // The rows show the category; the bar still counts what's ticked.
    expect(await screen.findByRole('checkbox', { name: /^Uber.*· Shopping$/ })).toBeVisible();
    expect(within(bar()).getByRole('status')).toHaveTextContent('2 selected');
    expect(screen.getByRole('checkbox', { name: /^Delta.*· Shopping$/ })).toBeVisible();

    // Tags: ticking one gives it to all of them.
    await user.click(within(bar()).getByRole('button', { name: 'Tags' }));
    let picker = await screen.findByRole('dialog', { name: 'Tags' });
    await user.click(within(picker).getByRole('checkbox', { name: 'One-off' }));
    expect(within(picker).getByRole('checkbox', { name: 'One-off' })).toBeChecked();
    await user.click(within(picker).getByRole('button', { name: 'Done' }));

    // With one that hasn't got it, it shows a dash; ticking it gives it to that one too.
    await tick(user, 'Delta');
    await tick(user, 'Target');
    expect(within(bar()).getByRole('status')).toHaveTextContent('2 selected');
    await user.click(within(bar()).getByRole('button', { name: 'Tags' }));
    picker = await screen.findByRole('dialog', { name: 'Tags' });
    expect(within(picker).getByRole('checkbox', { name: 'One-off' })).toBePartiallyChecked();
    await user.click(within(picker).getByRole('checkbox', { name: 'One-off' }));
    expect(within(picker).getByRole('checkbox', { name: 'One-off' })).toBeChecked();
    // Unticking takes it off all of them.
    await user.click(within(picker).getByRole('checkbox', { name: 'One-off' }));
    expect(within(picker).getByRole('checkbox', { name: 'One-off' })).not.toBeChecked();
    await user.click(within(picker).getByRole('checkbox', { name: 'One-off' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));

    // Done: rows open again. Uber, Delta and Target have One-off.
    await user.click(within(bar()).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'Selected transactions' })).toBeNull();
    for (const merchant of ['Uber', 'Delta', 'Target']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${merchant}`) }));
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByRole('button', { name: /^Tags: / })).toHaveAccessibleName(
        'Tags: One-off',
      );
      await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    }
  });

  it('selects all of an account’s transactions, and in a report’s list', async () => {
    const user = await importAmex();
    // Tapping the tab closes the import page still open on it.
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await user.click(await screen.findByRole('button', { name: /^Amex card/ }));
    // The account's page is titled with its name.
    await loadedPage('Amex card');
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(within(bar()).getByRole('status')).toHaveTextContent('5 selected');
    await user.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect(within(bar()).getByRole('status')).toHaveTextContent('0 selected');
    expect(within(bar()).getByRole('button', { name: 'Category' })).toBeDisabled();
    await tick(user, 'Uber');
    await tick(user, 'Whole Foods');
    await categorize(user, 'groceries', 'Groceries');
    expect(await screen.findByRole('checkbox', { name: /^Uber.*· Groceries$/ })).toBeVisible();
    expect(within(bar()).getByRole('status')).toHaveTextContent('2 selected');
    await user.click(within(bar()).getByRole('button', { name: 'Done' }));

    // A report's list selects in place.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Spending' }));
    await user.click(
      await screen.findByRole('button', { name: 'Sub-categories of Food & Dining' }),
    );
    await user.click(screen.getByRole('button', { name: /^Groceries/ }));
    const list = screen.getByRole('region', { name: 'Groceries transactions' });
    await user.click(within(list).getByRole('button', { name: 'Select' }));
    await user.click(within(list).getByRole('checkbox', { name: /^Uber/ }));
    await categorize(user, 'taxi', 'Taxi & Ride Shares');
    // It leaves Groceries, so nothing ticked is left in the list.
    await waitFor(() => {
      expect(within(list).queryByRole('checkbox', { name: /^Uber/ })).toBeNull();
    });
    expect(within(bar()).getByRole('status')).toHaveTextContent('0 selected');
  });
});
