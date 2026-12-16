import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const csvFile = (name: string, text: string) => new File([text], name, { type: 'text/csv' });

describe('removing an account', () => {
  it('asks first, says what goes, then removes it and its transactions', async () => {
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
    await user.click(await screen.findByRole('button', { name: 'Remove account' }));
    const sheet = screen.getByRole('dialog', { name: 'Remove Amex card?' });
    expect(sheet).toHaveTextContent('Its 5 transactions and 1 import go too.');
    // Cancel keeps it.
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove account' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove account' }),
    );
    // Back on Accounts, without it.
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Amex card/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Chase card/ })).toBeVisible();
  });
});
