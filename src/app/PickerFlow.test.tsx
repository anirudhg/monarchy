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
  await user.click(await screen.findByRole('button', { name: 'Usage' }));
  const row = screen.getByText(label).closest('div');
  if (!row) throw new Error(`no row ${label}`);
  return within(row).getByRole('definition').textContent;
}

describe('picking a category', () => {
  it('searches on the phone, guesses from recent picks, and browses the list', async () => {
    const user = await importAmex();

    // Search: "lyft" finds Taxi & Ride Shares. Nothing has been picked yet, so no guesses.
    await open(user, 'Uber');
    expect(within(sheet()).queryByRole('group', { name: 'Suggested' })).toBeNull();
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    // The search is ready to type into.
    const search = within(sheet()).getByRole('searchbox', { name: 'Search categories' });
    expect(search).toHaveFocus();
    await user.type(search, 'lyft');
    const results = within(sheet()).getByRole('list', { name: 'Results' });
    await user.click(within(results).getAllByRole('button')[0] ?? results);
    expect(await screen.findByRole('dialog', { name: 'Make a rule from this?' })).toBeVisible();
    await noRule(user, 'Uber', 'Taxi & Ride Shares');

    // Guesses: a recent pick is one tap away, and saves straight away.
    await open(user, 'Target');
    const suggested = within(sheet()).getByRole('group', { name: 'Suggested' });
    await user.click(within(suggested).getByRole('button', { name: 'Taxi & Ride Shares' }));
    await noRule(user, 'Target', 'Taxi & Ride Shares');

    // Browse: the full list, grouped by category, ending with Uncategorized, ticked here.
    await open(user, 'Delta Air Lines');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    expect(within(sheet()).getByRole('button', { name: 'Uncategorized' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await user.click(within(sheet()).getByRole('button', { name: 'Travel & Vacation' }));
    await noRule(user, 'Delta Air Lines', 'Travel & Vacation');

    // A search with no match, then back to the transaction without picking.
    await open(user, 'Whole Foods');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    await user.type(within(sheet()).getByRole('searchbox'), 'zzz');
    expect(within(sheet()).getByText('No matches. Pick from the list below.')).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Back' }));
    expect(within(sheet()).getByRole('heading', { name: 'Whole Foods' })).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));

    // Back to uncategorized.
    await open(user, 'Target');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Taxi & Ride Shares' }));
    expect(within(sheet()).getByRole('button', { name: 'Uncategorized' })).not.toHaveAttribute(
      'aria-current',
    );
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

  it('makes a sub-category from the search and categorizes the transaction under it', async () => {
    const user = await importAmex();
    await open(user, 'Target');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Uncategorized' }));
    const search = within(sheet()).getByRole('searchbox', { name: 'Search categories' });

    // Not offered for a name that already exists.
    await user.type(search, 'groceries');
    expect(within(sheet()).queryByRole('button', { name: /New sub-category/ })).toBeNull();

    await user.clear(search);
    await user.type(search, 'dog walker');
    await user.click(
      within(sheet()).getByRole('button', { name: '+ New sub-category “Dog walker”' }),
    );

    const form = screen.getByRole('dialog', { name: 'New sub-category' });
    expect(within(form).getByRole('textbox', { name: 'Name' })).toHaveValue('Dog walker');
    // "dog" finds Pets, so its category is the guess.
    const category = within(form).getByRole('combobox', { name: 'Category' });
    expect(category).toHaveDisplayValue('Travel & Lifestyle');

    // Back, and a name that already exists in that category.
    await user.click(within(form).getByRole('button', { name: 'Back' }));
    await user.type(await screen.findByRole('searchbox', { name: 'Search categories' }), 'pet');
    await user.click(screen.getByRole('button', { name: '+ New sub-category “Pet”' }));
    const again = screen.getByRole('dialog', { name: 'New sub-category' });
    await user.type(within(again).getByRole('textbox', { name: 'Name' }), 's');
    await user.click(within(again).getByRole('button', { name: 'Save' }));
    expect(await within(again).findByRole('alert')).toHaveTextContent(
      'A sub-category named “Pets” already exists in Travel & Lifestyle.',
    );

    const name = within(again).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Pet sitting');
    await user.selectOptions(within(again).getByRole('combobox', { name: 'Category' }), 'Children');
    await user.click(within(again).getByRole('button', { name: 'Save' }));

    // Filed, then the usual rule offer.
    const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
    expect(within(offer).getByText(/Categorized as Pet sitting\./)).toBeVisible();
    await noRule(user, 'Target', 'Pet sitting');

    // It's a sub-category like any other.
    await open(user, 'Target');
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Pet sitting' }));
    expect(
      within(screen.getByRole('region', { name: 'Children' })).getByRole('button', {
        name: 'Pet sitting',
      }),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Back' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));

    expect(await usage(user, 'Made a sub-category from a search')).toBe('1');
  });
});
