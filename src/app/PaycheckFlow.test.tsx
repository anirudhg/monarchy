import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import chaseCheckingCsv from '../import/fixtures/chase-checking.csv?raw';
import { App } from './App';
import { loadedPage } from '../test/loaded';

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

const NOVEMBER = 'Chase0001_Activity20261101_20261130_20261209.CSV';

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

/** A list of values' rows, as [name, value], on the page showing. */
const values = (name: string) =>
  [...document.querySelectorAll(`[aria-label="${name}"] :is(.value-row, .nav-row)`)]
    .filter((row) => row.closest('[hidden]') === null)
    .map((row) => [row.firstElementChild?.textContent, row.lastElementChild?.textContent]);

/** The step showing: its heading. */
const step = (name: string) => loadedPage(name);

const next = (user: UserEvent) => user.click(screen.getByRole('button', { name: 'Continue' }));

/** On a total's step: types an amount and taps Add (or Subtract). */
async function add(user: UserEvent, label: string, amount: string, button = 'Add') {
  await user.type(screen.getByRole('textbox', { name: label }), amount);
  await user.click(screen.getByRole('button', { name: button }));
}

/** The offer card, by its question. */
const offer = async () => {
  const card = (await screen.findByText('See your whole paycheck?')).closest('.card');
  if (!(card instanceof HTMLElement)) throw new Error('no offer');
  return card;
};

describe('paychecks', () => {
  it('sets up a paycheck from the offer after an import, a step per page', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Import statements' });
    await importFiles(user, [new File([chaseCheckingCsv], NOVEMBER)]);

    // The deposit says payroll, so the import offers it.
    await user.click(within(await offer()).getByRole('button', { name: 'Set up paycheck' }));
    expect(await step('Set up paycheck')).toBeVisible();
    expect(screen.getByText('Step 1 of 8')).toBeVisible();
    // Said once, before the steps: no need to repeat it every payday.
    const once = screen.getByText('Enter it once. Monarchy reuses it until your pay changes.');
    expect(once.compareDocumentPosition(screen.getByRole('list'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.queryByText(/You do this once/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Start' }));

    await step('Your paycheck');
    const deposit = screen.getByRole('combobox', { name: 'Deposit' });
    expect(within(deposit).getAllByRole('option')[0]).toHaveTextContent(
      /\$4,500\.00 · Acme Corp Payroll$/,
    );
    const employer = screen.getByRole('textbox', { name: 'Employer' });
    expect(employer).toHaveValue('Acme Corp');
    await user.clear(employer);
    await user.type(employer, 'Acme');
    await next(user);

    await step('Gross pay');
    await user.type(screen.getByRole('textbox', { name: 'Gross pay' }), '620000');
    await next(user);

    // Taxes add up like a calculator; tapping an amount takes it off, and Continue takes one
    // typed but not added.
    await step('Taxes');
    await add(user, 'Taxes', '70000');
    await add(user, 'Taxes', '15000');
    expect(values('Taxes total')).toEqual([['Total', '$850.00']]);
    await user.click(screen.getByRole('button', { name: 'Remove $150.00' }));
    await user.type(screen.getByRole('textbox', { name: 'Taxes' }), '20000');
    await next(user);

    await step('401(k)');
    await add(user, '401(k)', '5000');
    // Back goes a step back, with what was typed there.
    await user.click(screen.getByRole('button', { name: 'Back to Taxes' }));
    expect(values('Taxes total')).toEqual([['Total', '$900.00']]);
    await next(user);
    await step('401(k)');
    await user.type(screen.getByRole('textbox', { name: '401(k)' }), '45000');
    await next(user);

    await step('HSA');
    await next(user);

    await step('ESPP');
    await add(user, 'ESPP', '30000');
    await add(user, 'ESPP', '10000', 'Subtract');
    expect(values('ESPP total')).toEqual([['Total', '$200.00']]);
    await next(user);

    // Benefits is the rest, so take home is the deposit.
    await step('Review');
    expect(values('Acme paycheck')).toEqual([
      ['Gross pay', '$6,200.00'],
      ['Taxes', '-$900.00'],
      ['401(k)', '-$450.00'],
      ['HSA', '$0.00'],
      ['ESPP', '-$200.00'],
      ['Benefits', '-$150.00'],
      ['Take home', '$4,500.00'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Save paycheck' }));

    // Back where it started, without the offer.
    expect(await step('Import')).toBeVisible();
    expect(screen.queryByText('See your whole paycheck?')).toBeNull();

    // Cash flow counts gross pay in, and taxes, saving and ESPP out.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Cash flow' }));
    await user.click(screen.getByRole('button', { name: 'Month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    const boxes = within(screen.getByRole('group', { name: 'Cash flow' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(boxes[0]).toBe('Paychecks, $6,200, 100%');
    expect(boxes).toEqual(expect.arrayContaining(['Taxes, $900, 15%']));
    expect(boxes.some((b) => b?.startsWith('Equity, -$200'))).toBe(true);
    expect(boxes.some((b) => b?.startsWith('Savings, $450'))).toBe(true);
    expect(screen.queryByText('See your whole paycheck?')).toBeNull();

    // Tapping Savings splits it into what was saved, picked together.
    await user.click(screen.getByRole('button', { name: /^Savings, \$450/ }));
    const parts = within(screen.getByRole('group', { name: 'Cash flow' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
      .filter((b) => b?.startsWith('Savings: '));
    expect(parts.length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Savings, / })).toBeNull();
    const card = screen.getByRole('region', { name: 'Selected' });
    expect(card).toHaveTextContent(/^Savings\$450\.00/);
    await user.click(within(card).getByRole('button', { name: 'Combine' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Savings, \$450/ })).toBeVisible();
    });

    // A check-in: $2,000 of taxes so far, $1,000 of it paid in shares; $900 was recorded.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Paychecks' }));
    await user.click(await screen.findByRole('button', { name: 'Acme' }));
    await user.click(await screen.findByRole('button', { name: 'Check in' }));
    await step('Check in');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await step('Stub date');
    await next(user);
    await step('Taxes');
    await user.type(screen.getByRole('textbox', { name: 'Taxes' }), '200000');
    await next(user);
    for (const name of ['401(k)', 'HSA', 'ESPP']) {
      await step(name);
      await next(user);
    }
    await step('Shares');
    await user.type(screen.getByRole('textbox', { name: 'Share income' }), '300000');
    await user.type(screen.getByRole('textbox', { name: 'Share offset' }), '200000');
    await next(user);
    await step('Review');
    expect(values('Changes')).toEqual([
      ['Taxes', '+$100.00'],
      ['Taxes paid in shares', '$1,000.00'],
    ]);
    expect(screen.getByText('Spread over 1 paycheck.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save check-in' }));
    expect(await step('Acme')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Dec 12, 2026' })).toBeVisible();

    // The deposit's sheet shows the paycheck, check-in included.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
    await waitFor(() => {
      expect(values('Acme paycheck')[0]).toEqual(['Gross pay', '$6,300.00']);
    });
    expect(values('Acme paycheck')[1]).toEqual(['Taxes', '-$1,000.00']);
  });

  it('offers set-up on Cash flow and the deposit, and updates from a paycheck 1% off', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Import statements' });
    await importFiles(user, [new File([chaseCheckingCsv], NOVEMBER)]);
    await user.click(within(await offer()).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('See your whole paycheck?')).toBeNull();

    // Cash flow offers it until Not now.
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(await screen.findByRole('button', { name: 'Cash flow' }));
    await user.click(within(await offer()).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('See your whole paycheck?')).toBeNull();

    // The deposit's sheet offers it too.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Acme Corp Payroll/ }));
    await user.click(
      await within(screen.getByRole('dialog')).findByRole('button', { name: 'Set up paycheck' }),
    );
    await step('Set up paycheck');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await step('Your paycheck');
    await next(user);
    await step('Gross pay');
    await user.type(screen.getByRole('textbox', { name: 'Gross pay' }), '600000');
    await next(user);
    await step('Taxes');
    await user.type(screen.getByRole('textbox', { name: 'Taxes' }), '150000');
    await next(user);
    for (const name of ['401(k)', 'HSA', 'ESPP']) {
      await step(name);
      await next(user);
    }
    await step('Review');
    await user.click(screen.getByRole('button', { name: 'Save paycheck' }));
    expect(await step('Transactions')).toBeVisible();

    // A paycheck $500 more: the sheet asks to update, from it on.
    await importFiles(user, [
      new File([RAISE_CSV], 'Chase0001_Activity20261201_20261215_20261216.CSV'),
    ]);
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    const rows = await screen.findAllByRole('button', { name: /^Acme Corp Payroll/ });
    await user.click(rows[0] ?? document.body);
    const sheet = screen.getByRole('dialog');
    expect(
      await within(sheet).findByText('$500.00 more than your usual Acme Corp paycheck.'),
    ).toBeVisible();
    await user.click(within(sheet).getByRole('button', { name: 'Update paycheck' }));

    await step('Update paycheck');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await step('Your paycheck');
    expect(screen.getByRole('combobox', { name: 'Deposit' })).toHaveDisplayValue(
      /^Dec 15, 2026 · /,
    );
    await next(user);
    const gross = await screen.findByRole('textbox', { name: 'Gross pay' });
    expect(gross).toHaveValue('$6,000.00');
    await user.clear(gross);
    await user.type(gross, '650000');
    await next(user);
    await step('Taxes');
    expect(values('Taxes total')).toEqual([['Total', '$1,500.00']]);
    for (const name of ['Taxes', '401(k)', 'HSA', 'ESPP']) {
      await step(name);
      await next(user);
    }
    await step('Review');
    await user.click(screen.getByRole('button', { name: 'Save paycheck' }));
    await step('Transactions');

    // No note now, and the older paycheck keeps the first version.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Paychecks' }));
    await user.click(await screen.findByRole('button', { name: 'Acme Corp' }));
    await step('Acme Corp');
    expect(screen.queryByText(/paycheck was/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Since Dec 15, 2026' })).toBeVisible();
  });

  it('says at the top of the review when the numbers don’t add up, and goes back to fix them', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Import statements' });
    await importFiles(user, [new File([chaseCheckingCsv], NOVEMBER)]);
    await user.click(within(await offer()).getByRole('button', { name: 'Set up paycheck' }));
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await step('Your paycheck');
    await next(user);

    // Amounts fill from the right, with commas: 5, 0, 0, 0, 0, 0 is $5,000.00.
    await step('Gross pay');
    const gross = screen.getByRole('textbox', { name: 'Gross pay' });
    await user.type(gross, '5');
    expect(gross).toHaveValue('$0.05');
    await user.type(gross, '00000');
    expect(gross).toHaveValue('$5,000.00');
    await next(user);
    await step('Taxes');
    await user.type(screen.getByRole('textbox', { name: 'Taxes' }), '100000');
    await next(user);
    for (const name of ['401(k)', 'HSA', 'ESPP']) {
      await step(name);
      await next(user);
    }

    // $5,000 less the $4,500 deposit leaves $500, and $1,000 of taxes is $500 too much.
    await step('Review');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This doesn’t add up');
    expect(alert).toHaveTextContent(
      'Gross pay $5,000.00 minus take home $4,500.00 leaves $500.00 for deductions.',
    );
    expect(alert).toHaveTextContent('You entered $1,000.00, $500.00 too much.');
    // Above the rows, with no Benefits row and no Save.
    const rows = screen.getByRole('group', { name: 'Acme Corp paycheck' });
    expect(alert.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(values('Acme Corp paycheck').map(([name]) => name)).not.toContain('Benefits');
    expect(screen.queryByRole('button', { name: 'Save paycheck' })).toBeNull();

    // Tapping Gross pay goes back to it; the steps after it keep what was typed.
    await user.click(within(rows).getByRole('button', { name: /^Gross pay/ }));
    await step('Gross pay');
    const fix = screen.getByRole('textbox', { name: 'Gross pay' });
    await user.clear(fix);
    await user.type(fix, '600000');
    await next(user);
    await step('Taxes');
    expect(values('Taxes total')).toEqual([['Total', '$1,000.00']]);
    for (const name of ['Taxes', '401(k)', 'HSA', 'ESPP']) {
      await step(name);
      await next(user);
    }
    await step('Review');
    expect(screen.queryByText('This doesn’t add up')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save paycheck' })).toBeVisible();
  });
});
