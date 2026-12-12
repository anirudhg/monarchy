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

/** Pick an option by its visible text. (selectOptions matches innerHTML, which escapes "&".) */
async function choose(user: UserEvent, label: string, option: string) {
  const select = within(sheet()).getByLabelText(label);
  await user.selectOptions(select, within(select).getByRole('option', { name: option }));
}

async function fileFirst(user: UserEvent, row: RegExp, category: string) {
  const [first] = await screen.findAllByRole('button', { name: row });
  if (!first) throw new Error(`no row ${String(row)}`);
  await user.click(first);
  await user.click(within(sheet()).getByRole('button', { name: /^Category: / }));
  await user.click(within(sheet()).getByRole('button', { name: category }));
  await screen.findByRole('dialog', { name: 'Make a rule from this?' });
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

    // File one Trader Joe's and make a rule: it offers to file the other one too.
    const [traderJoes] = await screen.findAllByRole('button', { name: /^Trader Joe's/ });
    if (traderJoes) await user.click(traderJoes);
    // Only the merchant is shown, not the bank's description or category.
    expect(within(sheet()).queryByText(/TRADER JOE'S #123/)).not.toBeInTheDocument();
    expect(within(sheet()).queryByText(/Bank category/)).not.toBeInTheDocument();
    await user.click(within(sheet()).getByRole('button', { name: 'Close' }));
    await fileFirst(user, /^Trader Joe's/, 'Groceries');
    expect(within(sheet()).getByText("Merchant contains “Trader Joe's” → Groceries")).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Make a rule' }));
    expect(within(sheet()).getByLabelText('Text')).toHaveValue("Trader Joe's");
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(await within(sheet()).findByText('1 past transaction matches')).toBeVisible();
    expect(within(sheet()).getByLabelText('Categorize it as Groceries')).toBeChecked();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Trader Joe's.*Groceries/ })).toHaveLength(2);
    });

    // A card payment suggests matching the start of the merchant.
    await fileFirst(user, /^Automatic Payment/, 'Account Transfer');
    expect(
      within(sheet()).getByText(
        'Merchant starts with “Automatic Payment - Thank” → Account Transfer',
      ),
    ).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Not now' }));

    // Usage counts, in Settings.
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByText('Usage counts'));
    const count = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
    expect(count('Rules created')).toBe('1');
    expect(count('“Make a rule?” asked')).toBe('2');
    expect(count('“Make a rule?” accepted')).toBe('1');
    expect(count('Applied to all past matches')).toBe('1');

    // The rule is listed.
    await user.click(screen.getByRole('button', { name: 'Categories' }));
    await user.click(await screen.findByRole('button', { name: 'Rules' }));
    const rule = await screen.findByRole('button', { name: /Merchant contains “Trader Joe's”/ });

    // Edit it to another category: what it filed moves along, once confirmed.
    await user.click(rule);
    await choose(user, 'Categorize as', 'Restaurants & Bars');
    await user.click(within(sheet()).getByRole('button', { name: 'Next' }));
    expect(
      await within(sheet()).findByText('2 transactions categorized by this rule'),
    ).toBeVisible();
    expect(within(sheet()).getByLabelText('Move to Restaurants & Bars')).toBeChecked();
    await user.click(within(sheet()).getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('→ Restaurants & Bars')).toBeVisible();

    // Delete it: nothing moves.
    await user.click(screen.getByRole('button', { name: /Merchant contains “Trader Joe's”/ }));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete rule…' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete rule' }));
    expect(await screen.findByText(/No rules yet/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await waitFor(() => {
      expect(
        screen.getAllByRole('button', { name: /Trader Joe's.*Restaurants & Bars/ }),
      ).toHaveLength(2);
    });
  });
});
