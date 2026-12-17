import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import chaseCheckingCsv from '../import/fixtures/chase-checking.csv?raw';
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

// A later paycheck, $500 more than the first: more than 1% off.
const RAISE_CSV = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
CREDIT,12/15/2026,"ACME CORP       PAYROLL                    PPD ID: 1234567890",5000.00,ACH_CREDIT,9682.10,,
`;

async function importFiles(user: UserEvent, files: File[]) {
  // Twice: the second tap goes back to the top of the tab.
  await user.click(screen.getByRole('button', { name: 'Accounts' }));
  await user.click(screen.getByRole('button', { name: 'Accounts' }));
  await user.click(await screen.findByRole('button', { name: /^Import (more )?statements$/ }));
  await userEvent.upload(screen.getByLabelText(/Choose CSV files/), files);
  await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions?$/ }));
  await screen.findByText(/^Added \d+ transactions?\.$/);
}

async function categorizeAsPaychecks(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Transactions' }));
  await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
  const sheet = screen.getByRole('dialog');
  await user.click(within(sheet).getByRole('button', { name: 'Category: Uncategorized' }));
  await user.type(await screen.findByRole('searchbox', { name: 'Search categories' }), 'paychecks');
  const results = screen.getByRole('list', { name: 'Results' });
  await user.click(within(results).getAllByRole('button')[0] ?? results);
  const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
  await user.click(within(offer).getByRole('button', { name: 'Not now' }));
  await screen.findByRole('button', { name: /^Acme Corp Payroll.*Paychecks/ });
}

/** Types a deduction into the last line on the form. */
async function typeLine(user: UserEvent, name: string, amount: string) {
  const lines = screen.getAllByRole('group', { name: /^Line \d+$/ });
  const line = lines.at(-1);
  if (!line) throw new Error('no line');
  await user.type(within(line).getByRole('textbox', { name: 'Name' }), name);
  await user.type(within(line).getByRole('textbox', { name: 'Amount' }), amount);
}

/** A list of values' rows, as [name, value], on the page showing. */
const values = (name: string) =>
  [...document.querySelectorAll(`dl[aria-label="${name}"] .value-row`)]
    .filter((row) => row.closest('[hidden]') === null)
    .map((row) => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent]);

describe('paychecks', () => {
  it('turns a deposit into gross pay and deductions, with share vests and check-ins', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Import statements' });
    await importFiles(user, [
      new File([chaseCheckingCsv], 'Chase0001_Activity20261101_20261130_20261209.CSV'),
    ]);
    await categorizeAsPaychecks(user);

    // Settings → Paychecks, empty, then a template from the deposit.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Paychecks' }));
    expect(await screen.findByText(/^No paychecks yet\./)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add paycheck' }));
    const deposit = await screen.findByRole('combobox', { name: 'Deposit' });
    expect(within(deposit).getAllByRole('option')[0]).toHaveTextContent(
      /\$4,500\.00 · Acme Corp Payroll$/,
    );
    await user.type(screen.getByRole('textbox', { name: 'Employer' }), 'Acme');
    await user.type(screen.getByRole('textbox', { name: 'Gross pay' }), '5000');
    await typeLine(user, 'Federal tax', '900');
    // The category follows the name until one's picked.
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue('Taxes');
    await user.click(screen.getByRole('button', { name: 'Add deduction' }));
    await typeLine(user, '401k', '450');
    await user.click(screen.getByRole('button', { name: 'Add deduction' }));
    await typeLine(user, 'Medical', '150');
    const categories = screen.getAllByRole<HTMLSelectElement>('combobox', { name: 'Category' });
    expect(categories.map((c) => c.selectedOptions[0]?.text)).toEqual([
      'Taxes',
      'Retirement',
      'Medical',
    ]);

    // It has to match the deposit.
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'That’s $1,000.00 off the deposit. Check the amounts.',
    );
    const gross = screen.getByRole('textbox', { name: 'Gross pay' });
    await user.clear(gross);
    await user.type(gross, '6000');
    expect(values('Take home')).toEqual([
      ['Take home', '$4,500.00'],
      ['Deposit', '$4,500.00'],
      ['Left to match', '$0.00'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // The template's page, in place of the form.
    expect(await screen.findByRole('heading', { name: 'Acme', level: 1 })).toBeVisible();
    expect(values('Template')).toEqual([
      ['Gross pay', '$6,000.00'],
      ['Federal tax', '-$900.00'],
      ['401k', '-$450.00'],
      ['Medical', '-$150.00'],
      ['Take home', '$4,500.00'],
    ]);

    // Cash flow counts gross pay in, and taxes and saving out.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Cash flow' }));
    await user.click(screen.getByRole('button', { name: 'Month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    const boxes = within(screen.getByRole('group', { name: 'Cash flow' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(boxes[0]).toBe('Paychecks, $6,000, 100%');
    expect(boxes).toEqual(expect.arrayContaining(['Taxes, $900, 15%']));
    expect(boxes.some((b) => b?.startsWith('Savings, $450'))).toBe(true);

    // The deposit's sheet shows the breakdown.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
    await waitFor(() => {
      expect(values('Acme paycheck')[0]).toEqual(['Gross pay', '$6,000.00']);
    });
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));

    // A share vest: the template's tax lines, to fill in.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Add share vest' }));
    expect(await screen.findByRole('heading', { name: 'Share vest' })).toBeVisible();
    const vestLine = screen.getByRole('group', { name: 'Federal tax' });
    await user.type(within(vestLine).getByRole('textbox', { name: 'Amount' }), '2000');
    expect(values('Vest total')).toEqual([['RSU Income', '$2,000.00']]);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Dec 12, 2026 · $2,000.00' })).toBeVisible();

    // A check-in: the stub says $3,000 of federal tax so far; $900 + $2,000 was recorded.
    await user.click(screen.getByRole('button', { name: 'Add check-in' }));
    expect(await screen.findByRole('heading', { name: 'Check-in' })).toBeVisible();
    expect(
      screen.getAllByRole('textbox').map((box) => box.getAttribute('aria-label') ?? ''),
    ).toHaveLength(3);
    await user.type(screen.getByRole('textbox', { name: 'Federal tax' }), '3000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Dec 12, 2026' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
    await waitFor(() => {
      expect(values('Acme paycheck')).toHaveLength(5);
    });
    expect(values('Acme paycheck')).toEqual([
      ['Gross pay', '$6,100.00'],
      ['Federal tax', '-$1,000.00'],
      ['401k', '-$450.00'],
      ['Medical', '-$150.00'],
      ['Take home', '$4,500.00'],
    ]);
  });

  it('notes a paycheck more than 1% off the template, and updates from it on', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Import statements' });
    await importFiles(user, [
      new File([chaseCheckingCsv], 'Chase0001_Activity20261101_20261130_20261209.CSV'),
    ]);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Paychecks' }));
    await user.click(await screen.findByRole('button', { name: 'Add paycheck' }));
    await user.type(await screen.findByRole('textbox', { name: 'Employer' }), 'Acme');
    await user.type(screen.getByRole('textbox', { name: 'Gross pay' }), '6000');
    await typeLine(user, 'Federal tax', '1500');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Acme', level: 1 });
    expect(screen.queryByText(/paycheck was/)).toBeNull();

    await importFiles(user, [
      new File([RAISE_CSV], 'Chase0001_Activity20261201_20261215_20261216.CSV'),
    ]);
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    const rows = await screen.findAllByRole('button', { name: /^Acme Corp Payroll/ });
    await user.click(rows[0] ?? document.body);
    const sheet = screen.getByRole('dialog');
    expect(await within(sheet).findByText('$500.00 more than your Acme template.')).toBeVisible();
    await user.click(within(sheet).getByRole('button', { name: 'Update template' }));

    // The form, from that paycheck on.
    expect(await screen.findByRole('heading', { name: 'Update template' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'From' })).toHaveDisplayValue(/^Dec 15, 2026 · /);
    const gross = screen.getByRole('textbox', { name: 'Gross pay' });
    await user.clear(gross);
    await user.type(gross, '6500');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Transactions' });

    // The page has no note now, and the older paycheck keeps the first version.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Acme', level: 1 });
    expect(screen.queryByText(/paycheck was/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Since Dec 15, 2026' })).toBeVisible();
  });
});
