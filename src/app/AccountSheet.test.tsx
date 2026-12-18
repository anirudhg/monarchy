import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const csvFile = (name: string, text: string) => new File([text], name, { type: 'text/csv' });

describe('editing an account', () => {
  it('renames it, and removes it after asking, from Edit at the top', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await user.upload(screen.getByLabelText<HTMLInputElement>(/Choose CSV files/), [
      csvFile('Chase1234_Activity20261101_20261231_20261209.CSV', chaseCardCsv),
      csvFile('activity.csv', amexCsv),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 11 transactions' }));
    await user.click(await screen.findByRole('button', { name: 'See transactions' }));
    const tabs = screen.getByRole('navigation', { name: 'Sections' });
    await user.click(within(tabs).getByRole('button', { name: 'Accounts' }));

    await user.click(await screen.findByRole('button', { name: /^Amex card/ }));

    // Edit account sits under the account's name, apart from the bar with the back link, where
    // an Edit reads as editing the list.
    const edit = await screen.findByRole('button', { name: 'Edit account' });
    const title = screen.getByRole('heading', { name: 'Amex card', level: 1 });
    expect(title.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(edit);
    let sheet = screen.getByRole('dialog', { name: 'Amex card' });
    const name = within(sheet).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'chase card ••1234');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent(
      'There’s already an account called Chase card ••1234.',
    );
    await user.clear(name);
    await user.type(name, 'Gold card');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    // The page's title is the new name.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Gold card', level: 1 })).toBeVisible();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Remove asks first and says what goes; Cancel keeps it.
    await user.click(screen.getByRole('button', { name: 'Edit account' }));
    await user.click(screen.getByRole('button', { name: 'Remove account' }));
    sheet = screen.getByRole('dialog', { name: 'Remove Gold card?' });
    expect(sheet).toHaveTextContent('Its 5 transactions and 1 import go too.');
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit account' }));
    await user.click(screen.getByRole('button', { name: 'Remove account' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove account' }),
    );
    // Back on Accounts, without it.
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Gold card/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Chase card/ })).toBeVisible();
  });
});
