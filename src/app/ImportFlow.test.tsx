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

const CHASE_NAME = 'Chase1234_Activity20261101_20261231_20261209.CSV';

function csvFile(name: string, text: string): File {
  return new File([text], name, { type: 'text/csv' });
}

async function chooseFiles(files: File[]) {
  const input = screen.getByLabelText<HTMLInputElement>(/Choose CSV files/);
  await userEvent.upload(input, files);
}

describe('import flow', () => {
  it('imports statements, then skips everything on a re-import', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Empty home points to import.
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await chooseFiles([csvFile(CHASE_NAME, chaseCardCsv), csvFile('activity.csv', amexCsv)]);

    // Preview: formats detected, new accounts suggested, counts shown.
    expect(await screen.findByText(CHASE_NAME)).toBeInTheDocument();
    expect(screen.getByDisplayValue('New account: Chase card ••1234')).toBeInTheDocument();
    expect(screen.getByDisplayValue('New account: Amex card')).toBeInTheDocument();
    expect(await screen.findByText('6 new')).toBeInTheDocument();
    expect(screen.getByText('5 new')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Import 11 transactions' }));
    expect(await screen.findByText('Added 11 transactions.')).toBeInTheDocument();

    // Transactions list: merchant names cleaned up.
    await user.click(screen.getByRole('button', { name: 'See transactions' }));
    expect(await screen.findByText('Blue Bottle Coffee')).toBeInTheDocument();

    // Home: accounts with coverage. The Chase file name says Nov–Dec.
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    const chase = (await screen.findByText('Chase card ••1234')).closest('li');
    expect(chase).not.toBeNull();
    if (chase) expect(within(chase).getByText(/Uploaded through Dec 9, 2026/)).toBeInTheDocument();

    // An account opens its transactions.
    await user.click(screen.getByRole('button', { name: /^Chase card ••1234/ }));
    const line = await screen.findByRole('status', { name: 'Filter' });
    expect(line).toHaveTextContent('Chase card ••1234');
    expect(line).toHaveTextContent('6 transactions');
    await user.click(screen.getByRole('button', { name: 'Back to Accounts' }));

    // Re-import the same files: they go into the existing accounts and add nothing.
    await user.click(screen.getByRole('button', { name: 'Import more statements' }));
    await chooseFiles([csvFile(CHASE_NAME, chaseCardCsv), csvFile('activity.csv', amexCsv)]);
    expect(await screen.findByDisplayValue('Chase card ••1234')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Amex card')).toBeInTheDocument();
    expect(await screen.findByText('0 new · 6 already imported')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Import 0 transactions' }));
    expect(await screen.findByText('Added 0 transactions.')).toBeInTheDocument();
    expect(screen.getByText('Skipped 11 already imported.')).toBeInTheDocument();
  });

  it('explains files it can’t read without blocking the others', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Import (more )?statements$/ }));
    await chooseFiles([csvFile('notes.csv', 'Name,Phone\nA,1\n')]);
    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn’t look like a Chase or Amex/);
  });

  it('shows how far reading has got, and lists a file it couldn’t open', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Import (more )?statements$/ }));
    // One file iOS is slow to hand over, and one it can't.
    let handOver: (text: string) => void = () => {};
    const slow = csvFile(CHASE_NAME, '');
    slow.text = () =>
      new Promise((resolve) => {
        handOver = resolve;
      });
    const broken = csvFile('broken.csv', '');
    broken.text = () => Promise.reject(new DOMException('Could not read', 'NotReadableError'));
    await chooseFiles([slow, broken]);

    const progress = await screen.findByRole('progressbar', { name: 'Reading files' });
    expect(progress).toHaveAttribute('value', '1');
    expect(progress).toHaveAttribute('max', '2');
    expect(screen.getByText('Reading 1 of 2 files…')).toBeVisible();

    handOver(chaseCardCsv);
    expect(await screen.findByText(CHASE_NAME)).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('broken.csv');
    expect(alert).toHaveTextContent('Couldn’t open this file. Try choosing it again.');
  });

  it('keeps an import where it was while you look at another tab', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Import (more )?statements$/ }));
    await chooseFiles([csvFile('activity.csv', amexCsv)]);
    expect(await screen.findByText('activity.csv')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reports' }));
    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeVisible();
    expect(screen.queryByText('activity.csv')).not.toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    expect(screen.getByText('activity.csv')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Import \d+ transactions?$/ })).toBeVisible();
  });
});
