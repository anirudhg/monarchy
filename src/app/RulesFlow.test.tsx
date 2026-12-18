import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

const sheet = () => screen.getByRole('dialog');

/** Pick an option by its visible text. (selectOptions matches innerHTML, which escapes "&".) */
async function fileFirst(user: UserEvent, row: RegExp, category: string) {
  const [first] = await screen.findAllByRole('button', { name: row });
  if (!first) throw new Error(`no row ${String(row)}`);
  await user.click(first);
  await user.click(within(sheet()).getByRole('button', { name: /^Category: / }));
  await user.click(within(sheet()).getByRole('button', { name: category }));
  // The sheet stays open, with the rule offer in it.
  await screen.findByRole('region', { name: 'Make a rule from this?' });
}

/** Back on the transaction's sheet from a saved rule: close it. */
async function closeTransaction(user: UserEvent, merchant: string) {
  expect(await screen.findByRole('heading', { name: merchant })).toBeVisible();
  await user.click(within(sheet()).getByRole('button', { name: 'Close' }));
}

describe('rules', () => {
  it('offers a rule after filing, applies it to past matches, and edits and deletes it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
    await screen.findByText('Added 6 transactions.');
    await user.click(screen.getByRole('button', { name: 'Transactions' }));

    // File one Trader Joe's and make a rule: it offers to file the other one too, which the
    // bank's category filed (AI is off).
    const [traderJoes] = await screen.findAllByRole('button', { name: /^Trader Joe's/ });
    if (traderJoes) await user.click(traderJoes);
    // The bank's text is shown under the name, in case the name is unclear. Its category isn't.
    expect(within(sheet()).getByText("Bank text: TRADER JOE'S #123")).toBeVisible();
    expect(within(sheet()).queryByText(/Bank category/)).not.toBeInTheDocument();
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));
    await fileFirst(user, /^Trader Joe's/, 'Restaurants & Bars');
    expect(
      within(sheet()).getByText("Merchant contains “Trader Joe's” → Restaurants & Bars"),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Make a rule' }));
    expect(within(sheet()).getByLabelText('Text')).toHaveValue("Trader Joe's");
    // Nothing is focused for you: on the phone that would open the match menu.
    expect(sheet()).toHaveFocus();
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(await within(sheet()).findByText('1 past transaction matches')).toBeVisible();
    expect(within(sheet()).getByLabelText('Categorize it as Restaurants & Bars')).toBeChecked();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    await closeTransaction(user, "Trader Joe's");
    await waitFor(() => {
      expect(
        screen.getAllByRole('button', { name: /Trader Joe's.*Restaurants & Bars/ }),
      ).toHaveLength(2);
    });

    // A card payment suggests matching the start of the merchant.
    await fileFirst(user, /^Automatic Payment/, 'Account Transfer');
    expect(
      within(sheet()).getByText(
        'Merchant starts with “Automatic Payment - Thank” → Account Transfer',
      ),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Not now' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));

    // Usage counts, in Settings.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Usage' }));
    const count = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
    expect(count('Rules created')).toBe('1');
    expect(count('“Make a rule?” asked')).toBe('2');
    expect(count('“Make a rule?” accepted')).toBe('1');
    expect(count('Applied to all past matches')).toBe('1');

    // The rule is listed.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    const rule = await screen.findByRole('button', { name: /Merchant contains “Trader Joe's”/ });

    // Edit it to another category: what it filed moves along, once confirmed.
    await user.click(rule);
    // Like Tags: the label sits inside the box, and it opens the category picker.
    await user.click(within(sheet()).getByRole('button', { name: /^Categorize as: / }));
    const picker = await screen.findByRole('dialog', { name: 'Category' });
    await user.type(within(picker).getByRole('searchbox', { name: 'Search categories' }), 'groc');
    await user.click(
      within(within(picker).getByRole('list', { name: 'Results' })).getByRole('button', {
        name: /^Groceries/,
      }),
    );
    expect(
      await within(sheet()).findByRole('button', { name: 'Categorize as: Groceries' }),
    ).toBeVisible();
    // “Don’t categorize” stays a choice.
    await user.click(within(sheet()).getByRole('button', { name: 'Categorize as: Groceries' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Category' })).getByRole('button', {
        name: 'Don’t categorize',
      }),
    );
    expect(
      await within(sheet()).findByRole('button', { name: 'Categorize as: Don’t categorize' }),
    ).toBeVisible();
    await user.click(
      within(sheet()).getByRole('button', { name: 'Categorize as: Don’t categorize' }),
    );
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Category' })).getByRole('button', {
        name: 'Groceries',
      }),
    );
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(
      await within(sheet()).findByText('2 transactions categorized by this rule'),
    ).toBeVisible();
    expect(within(sheet()).getByLabelText('Move to Groceries')).toBeChecked();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('→ Groceries')).toBeVisible();

    // Delete it: nothing moves.
    await user.click(screen.getByRole('button', { name: /Merchant contains “Trader Joe's”/ }));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete rule…' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete rule' }));
    expect(await screen.findByText(/No rules yet/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Trader Joe's.*Groceries/ })).toHaveLength(2);
    });
  });

  it('matches the amount: starts on “is” this amount, offers between, more and less than', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
    await screen.findByText('Added 6 transactions.');
    await user.click(screen.getByRole('button', { name: 'Transactions' }));

    await fileFirst(user, /^Netflix/, 'Entertainment & Recreation');
    await user.click(within(sheet()).getByRole('button', { name: 'Make a rule' }));
    // Closed, the rule matches any amount.
    expect(within(sheet()).queryByLabelText('Amount')).not.toBeVisible();
    await user.click(within(sheet()).getByText('Amount', { selector: 'summary' }));
    const how = within(sheet()).getByLabelText<HTMLSelectElement>('Amount');
    expect(how).toHaveDisplayValue('is');
    expect(within(sheet()).getByLabelText('Value')).toHaveValue('$15.49');
    expect([...how.options].map((o) => o.text)).toEqual([
      'is',
      'between',
      'more than',
      'less than',
    ]);

    // Between asks for two amounts.
    await user.selectOptions(how, 'between');
    expect(within(sheet()).getByLabelText('From')).toHaveValue('$15.49');
    // Amounts fill from the right: 2, 0, 0, 0 is $20.00.
    await user.type(within(sheet()).getByLabelText('To'), '2000');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(
      await within(sheet()).findByText(/amount between \$15\.49 and \$20\.00 → Entertainment/),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Back' }));

    // More than; then editing the saved rule shows it the same way.
    await user.selectOptions(within(sheet()).getByLabelText('Amount'), 'more than');
    const value = within(sheet()).getByLabelText('Value');
    await user.clear(value);
    await user.type(value, '1000');
    expect(value).toHaveValue('$10.00');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(await within(sheet()).findByText(/amount more than \$10\.00/)).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    await closeTransaction(user, 'Netflix');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    await user.click(await screen.findByRole('button', { name: /amount more than \$10\.00/ }));
    expect(within(sheet()).getByLabelText('Amount')).toHaveDisplayValue('more than');
    expect(within(sheet()).getByLabelText('Value')).toHaveValue('$10.00');

    // An amount has to be there; a 0 typed alone stays empty.
    await user.selectOptions(within(sheet()).getByLabelText('Amount'), 'less than');
    await user.clear(within(sheet()).getByLabelText('Value'));
    await user.type(within(sheet()).getByLabelText('Value'), '0');
    expect(within(sheet()).getByLabelText('Value')).toHaveValue('');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(within(sheet()).getByRole('alert')).toHaveTextContent('Enter an amount.');
  });

  it('renames what a rule matches', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
    await screen.findByText('Added 6 transactions.');
    await user.click(screen.getByRole('button', { name: 'Transactions' }));

    await fileFirst(user, /^Netflix/, 'Entertainment & Recreation');
    await user.click(within(sheet()).getByRole('button', { name: 'Make a rule' }));
    await user.type(within(sheet()).getByLabelText('Rename to'), 'Movie night');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    await user.click(await within(sheet()).findByRole('button', { name: 'Save rule' }));
    // The sheet shows the new name at once.
    await closeTransaction(user, 'Movie night');
    expect(await screen.findByRole('button', { name: /^Movie night/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Netflix/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    const row = await screen.findByRole('button', { name: /netflix/i });
    expect(row).toHaveTextContent('→ Entertainment & Recreation · named Movie night');
    await user.click(row);
    expect(within(sheet()).getByLabelText('Rename to')).toHaveValue('Movie night');
  });

  it('matches money in, money out, or either', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([chaseCardCsv], 'Chase1234_Activity20261101_20261231_20261209.CSV'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 6 transactions' }));
    await screen.findByText('Added 6 transactions.');
    await user.click(screen.getByRole('button', { name: 'Transactions' }));

    await fileFirst(user, /^Netflix/, 'Entertainment & Recreation');
    await user.click(within(sheet()).getByRole('button', { name: 'Make a rule' }));
    // A field like the others, not buttons.
    const money = () => within(sheet()).getByRole('combobox', { name: 'Money' });
    const picked = () => (money() as HTMLSelectElement).selectedOptions[0]?.textContent; // a select
    expect(
      within(money())
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['In or out', 'In', 'Out']);
    expect(picked()).toBe('In or out');
    expect(within(sheet()).queryByRole('group', { name: /Money/ })).toBeNull();
    await user.selectOptions(money(), 'Out');
    expect(picked()).toBe('Out');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(
      await within(sheet()).findByText(/“Netflix”, money out → Entertainment & Recreation/),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    await closeTransaction(user, 'Netflix');

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    await user.click(await screen.findByRole('button', { name: /money out/ }));
    expect(picked()).toBe('Out');
  });
});
