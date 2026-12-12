import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import { answerRequest, streamedAnswers } from '../test/fakeClaude';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Whole Foods is groceries, Delta is unsure, the rest shopping. */
const pick = (merchant: string) =>
  /whole foods/i.test(merchant) ? 'groceries' : /delta/i.test(merchant) ? 'unsure' : 'shopping';

const sheet = () => screen.getByRole('dialog');

async function file(user: UserEvent, merchant: string, category: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${merchant}`) }));
  await user.click(within(sheet()).getByRole('button', { name: /^Category: / }));
  await user.click(within(sheet()).getByRole('button', { name: category }));
  const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
  await user.click(within(offer).getByRole('button', { name: 'Not now' }));
}

describe('AI accuracy check', () => {
  it('asks AI about merchants you filed, changes nothing, and shows where it disagreed', async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const body = typeof init?.body === 'string' ? init.body : '';
        bodies.push(body);
        return Promise.resolve(streamedAnswers(answerRequest(body, pick)));
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Import statements' }));
    await userEvent.upload(screen.getByLabelText(/Choose CSV files/), [
      new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Import 5 transactions' }));
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    await file(user, 'Whole Foods Market', 'Groceries');
    await file(user, 'Target', 'Shopping');
    await file(user, 'Uber Trip', 'Travel & Vacation');

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Set up AI' }));
    await navigator.clipboard.writeText(KEY);
    await user.click(await screen.findByRole('button', { name: 'Paste key' }));

    const check = within(await screen.findByRole('region', { name: 'Accuracy check' }));
    await user.click(check.getByRole('button', { name: 'Check accuracy' }));
    expect(
      await check.findByText('AI will look at 3 merchants you’ve filed. Nothing changes.'),
    ).toBeVisible();
    await user.click(check.getByRole('button', { name: 'Start' }));

    expect(await check.findByText('AI agreed on 2 of 3 (67%).')).toBeVisible();
    expect(check.getByText('Unsure on 0 (0%).')).toBeVisible();
    expect(check.getByText('Target: agree on 9 in 10, unsure on fewer than 1 in 5.')).toBeVisible();
    await user.click(check.getByText('Where AI disagreed (1)'));
    expect(check.getByText('Uber Trip')).toBeVisible();
    expect(check.getByText('You: Travel & Vacation · AI: Shopping')).toBeVisible();
    // Only merchant names and bank categories went out.
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toMatch(/23\.45|2345|2026-12-04/);

    // Nothing changed.
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(
      await screen.findByRole('button', { name: /^Uber Trip.*Travel & Vacation/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/· AI/)).toBeNull();
  });
});
