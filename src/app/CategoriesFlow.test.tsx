import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const sheet = () => screen.getByRole('dialog');

async function openCategory(user: UserEvent, name: string) {
  await user.click(await screen.findByText(name, { selector: 'summary span' }));
}

/** Pick an option by its visible text. (selectOptions matches innerHTML, which escapes "&".) */
async function choose(user: UserEvent, label: string, option: string) {
  const select = within(sheet()).getByLabelText(label);
  await user.selectOptions(select, within(select).getByRole('option', { name: option }));
}

async function fillName(user: UserEvent, name: string) {
  const input = within(sheet()).getByLabelText('Name');
  await user.clear(input);
  await user.type(input, name);
}

describe('managing categories', () => {
  it('creates, renames, archives, files a transaction, and deletes with a move', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Import one statement so there's something to file.
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
    await screen.findByText('Added 6 transactions.');

    // Create a category and a sub-category in it.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Categories' }));
    // It opens straight onto the categories, with no Rules button above them.
    await user.click(await screen.findByRole('button', { name: '+ Category' }));
    expect(screen.queryByRole('button', { name: 'Rules' })).toBeNull();
    await fillName(user, 'Date nights');
    await user.click(within(sheet()).getByRole('button', { name: 'Create' }));
    await openCategory(user, 'Date nights');
    await user.click(screen.getByRole('button', { name: 'Add a sub-category to Date nights' }));
    await fillName(user, 'Babysitter');
    await user.click(within(sheet()).getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('button', { name: 'Babysitter' })).toBeInTheDocument();

    // Duplicate names are refused, kindly.
    await user.click(screen.getByRole('button', { name: '+ Category' }));
    await fillName(user, 'date NIGHTS');
    await user.click(within(sheet()).getByRole('button', { name: 'Create' }));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent(
      'A category named “Date nights” already exists. Choose a different name.',
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Rename a built-in.
    await openCategory(user, 'Food & Dining');
    await user.click(screen.getByRole('button', { name: 'Coffee Shops' }));
    await fillName(user, 'Coffee & Tea');
    await user.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Coffee & Tea' })).toBeInTheDocument();

    // Archive and restore.
    await openCategory(user, 'Housing');
    await user.click(screen.getByRole('button', { name: 'HOA Fees' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Archive' }));
    const archived = await screen.findByRole('button', { name: /^HOA Fees\s*in Housing$/ });
    await user.click(archived);
    await user.click(within(sheet()).getByRole('button', { name: 'Restore' }));
    expect(await screen.findByRole('button', { name: 'HOA Fees' })).toBeInTheDocument();
    expect(screen.queryByText('Archived')).not.toBeInTheDocument();

    // File a transaction by hand.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /Blue Bottle Coffee/ }));
    // The bank's category filed it (AI is off).
    await user.click(within(sheet()).getByRole('button', { name: 'Category: Restaurants & Bars' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Coffee & Tea' }));
    // The sheet stays open after a pick, with the rule offer in it.
    const offer = await screen.findByRole('region', { name: 'Make a rule from this?' });
    await user.click(within(offer).getByRole('button', { name: 'Not now' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(
      await screen.findByRole('button', { name: /Blue Bottle Coffee.*Coffee & Tea/ }),
    ).toBeInTheDocument();

    // Delete the sub-category: its transaction has to move somewhere first. (Settings shows
    // Categories as it was left; tapping Settings again goes back to its top.)
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Categories' }));
    await openCategory(user, 'Food & Dining');
    await user.click(screen.getByRole('button', { name: 'Coffee & Tea' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete…' }));
    expect(
      await within(sheet()).findByText('1 transaction will become uncategorized.'),
    ).toBeInTheDocument();
    const confirm = within(sheet()).getByRole('button', { name: 'Delete Coffee & Tea' });
    expect(confirm).toBeEnabled();
    await choose(user, 'Move it to (optional)', 'Restaurants & Bars');
    await user.click(confirm);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Coffee & Tea' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(
      await screen.findByRole('button', { name: /Blue Bottle Coffee.*Restaurants & Bars/ }),
    ).toBeInTheDocument();
  });
});
