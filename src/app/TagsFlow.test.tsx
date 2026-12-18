import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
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

const dialog = (name: string) => screen.getByRole('dialog', { name });

async function open(user: UserEvent, merchant: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${merchant}`) }));
}

/** On an open transaction: tick these tags (making any that don't exist yet), then Done. */
async function tag(user: UserEvent, names: string[], merchant: string) {
  await user.click(within(dialog(merchant)).getByRole('button', { name: /^Tags: / }));
  const picker = await screen.findByRole('dialog', { name: 'Tags' });
  for (const name of names) {
    const box = within(picker).queryByRole('checkbox', { name });
    if (box) {
      await user.click(box);
    } else {
      await user.type(within(picker).getByRole('searchbox', { name: 'Search tags' }), name);
      await user.click(within(picker).getByRole('button', { name: `+ New tag “${name}”` }));
    }
    expect(await within(picker).findByRole('checkbox', { name })).toBeChecked();
  }
  await user.click(within(picker).getByRole('button', { name: 'Done' }));
}

async function close(user: UserEvent, merchant: string) {
  await user.click(within(dialog(merchant)).getByRole('button', { name: 'Close' }));
}

describe('tags', () => {
  it('tags a transaction, making a tag on the way, and filters down to or leaves out tags', async () => {
    const user = await importAmex();

    await open(user, 'Uber');
    expect(within(dialog('Uber')).getByRole('button', { name: 'Tags: None' })).toBeVisible();
    await tag(user, ['Kids', 'One-off'], 'Uber');
    // One-off first, then yours by name.
    expect(
      await within(dialog('Uber')).findByRole('button', { name: 'Tags: One-off, Kids' }),
    ).toBeVisible();
    await close(user, 'Uber');

    await open(user, 'Target');
    await tag(user, ['Kids'], 'Target');
    await close(user, 'Target');

    // Only with Kids: both. Then leave out One-off too: kids, without the one-off.
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const filter = () => dialog('Filter');
    await user.click(within(filter()).getByRole('button', { name: /^Only with \(tags\) Any$/ }));
    await user.click(within(filter()).getByRole('checkbox', { name: 'Kids' }));
    expect(
      within(filter()).getByRole('button', { name: /^Only with \(tags\) Kids$/ }),
    ).toBeVisible();
    expect(within(filter()).getByRole('button', { name: 'Show 2 transactions' })).toBeVisible();
    await user.click(
      within(filter()).getByRole('button', { name: /^Leave out \(tags\) Nothing$/ }),
    );
    const leaveOut = within(filter()).getByRole('group', { name: 'Leave out (tags)' });
    await user.click(within(leaveOut).getByRole('checkbox', { name: 'One-off' }));
    await user.click(within(filter()).getByRole('button', { name: 'Show 1 transaction' }));
    expect(screen.getByRole('button', { name: 'Filter · 2' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Filter' })).toHaveTextContent(/^1 transaction · /);
    expect(screen.getByRole('button', { name: /^Target/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Uber/ })).toBeNull();

    // The tags were saved.
    await open(user, 'Target');
    expect(within(dialog('Target')).getByRole('button', { name: 'Tags: Kids' })).toBeVisible();
  });

  it('renames and deletes tags in Settings, and One-off can’t be deleted', async () => {
    const user = await importAmex();
    await open(user, 'Uber');
    await tag(user, ['Kids'], 'Uber');
    await close(user, 'Uber');

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Tags' }));
    const list = await screen.findByRole('list', { name: 'Tags' });
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['One-off', 'Kids']);

    await user.click(within(list).getByRole('button', { name: 'One-off' }));
    expect(within(dialog('Edit tag')).queryByRole('button', { name: /Delete/ })).toBeNull();
    await user.click(within(dialog('Edit tag')).getByRole('button', { name: 'Cancel' }));

    await user.click(within(list).getByRole('button', { name: 'Kids' }));
    const name = within(dialog('Edit tag')).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'one-off');
    await user.click(within(dialog('Edit tag')).getByRole('button', { name: 'Save' }));
    expect(await within(dialog('Edit tag')).findByRole('alert')).toHaveTextContent(
      'You already have a tag called One-off.',
    );
    await user.clear(name);
    await user.type(name, 'Children');
    await user.click(within(dialog('Edit tag')).getByRole('button', { name: 'Save' }));
    expect(await within(list).findByRole('button', { name: 'Children' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: '+ Tag' }));
    await user.type(within(dialog('New tag')).getByRole('textbox', { name: 'Name' }), 'Trips');
    await user.click(within(dialog('New tag')).getByRole('button', { name: 'Save' }));
    expect(await within(list).findByRole('button', { name: 'Trips' })).toBeVisible();

    await user.click(within(list).getByRole('button', { name: 'Children' }));
    await user.click(within(dialog('Edit tag')).getByRole('button', { name: 'Delete tag…' }));
    const confirm = dialog('Delete this tag?');
    expect(confirm).toHaveTextContent('It comes off 1 transaction.');
    await user.click(within(confirm).getByRole('button', { name: 'Delete tag' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Children' })).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await open(user, 'Uber');
    expect(within(dialog('Uber')).getByRole('button', { name: 'Tags: None' })).toBeVisible();
  });

  it('makes a rule that only tags, and adds its tag to past matches', async () => {
    const user = await importAmex();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    await user.click(await screen.findByRole('button', { name: '+ Rule' }));
    const sheet = () => dialog('New rule');
    await user.type(within(sheet()).getByRole('textbox', { name: 'Text' }), 'uber');
    expect(
      within(sheet()).getByRole('button', { name: 'Categorize as: Don’t categorize' }),
    ).toBeVisible();

    // Neither a category nor a tag: nothing to do.
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Choose a category or a tag.');

    await user.click(within(sheet()).getByRole('button', { name: 'Tags: None' }));
    const picker = await screen.findByRole('dialog', { name: 'Tags' });
    await user.type(within(picker).getByRole('searchbox', { name: 'Search tags' }), 'Rides');
    await user.click(within(picker).getByRole('button', { name: '+ New tag “Rides”' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    expect(within(sheet()).getByRole('button', { name: 'Tags: Rides' })).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));

    const tags = await within(sheet()).findByRole('group', { name: '1 past transaction matches' });
    expect(within(tags).getByRole('radio', { name: 'Add Rides to it' })).toBeChecked();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('→ tags Rides')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await open(user, 'Uber');
    expect(within(dialog('Uber')).getByRole('button', { name: 'Tags: Rides' })).toBeVisible();
  });
});
