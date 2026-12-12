import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

/** A fake Anthropic API: Whole Foods is groceries, Delta is unsure, the rest shopping. */
function fakeClaude() {
  const bodies: string[] = [];
  const fetchFn = vi.fn((_url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    bodies.push(body);
    const request = JSON.parse(body) as { messages: { content: string }[] };
    const { merchants } = JSON.parse(request.messages[0]?.content ?? '{}') as {
      merchants: { i: number; merchant: string }[];
    };
    const answers = merchants.map(({ i, merchant }) => ({
      i,
      pick: /whole foods/i.test(merchant)
        ? 'groceries'
        : /delta/i.test(merchant)
          ? 'unsure'
          : 'shopping',
    }));
    const reply = {
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ answers }) }],
    };
    return Promise.resolve(new Response(JSON.stringify(reply), { status: 200 }));
  });
  vi.stubGlobal('fetch', fetchFn);
  return { fetchFn, bodies };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function importAmex() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Import' }));
  await userEvent.upload(screen.getByLabelText<HTMLInputElement>(/Choose CSV files/), [
    new File([amexCsv], 'activity.csv', { type: 'text/csv' }),
  ]);
  await user.click(await screen.findByRole('button', { name: 'Import 5 transactions' }));
  await screen.findByText('Added 5 transactions.');
  return user;
}

describe('AI after an import', () => {
  it('offers AI, sets up a key on the way, then categorizes and comes back', async () => {
    const claude = fakeClaude();
    const user = await importAmex();
    expect(
      await screen.findByText('Let AI categorize the 5 uncategorized transactions?'),
    ).toBeVisible();

    // No key yet: Set up AI opens, and saving the key comes back here and carries on.
    await user.click(screen.getByRole('button', { name: 'Categorize with AI' }));
    expect(await screen.findByRole('heading', { name: 'Set up AI' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back to Import' })).toBeVisible();
    await navigator.clipboard.writeText(KEY);
    await user.click(screen.getByRole('button', { name: 'Paste key' }));

    expect(await screen.findByText(/AI categorized 4 transactions\./)).toBeVisible();
    expect(screen.getByText(/1 left uncategorized: AI wasn’t sure\./)).toBeVisible();
    expect(claude.fetchFn).toHaveBeenCalledTimes(1);
    // Only merchant names and the bank's categories went out: no amounts or dates.
    expect(claude.bodies[0]).not.toMatch(/112\.8|11280|2026-12-01|activity\.csv/);

    await user.click(screen.getByRole('button', { name: 'See transactions' }));
    expect((await screen.findAllByText(/Groceries · AI/)).length).toBe(1);
  });

  it('Not now hides the offer', async () => {
    fakeClaude();
    const user = await importAmex();
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
  });

  it('explains an error from Claude without losing the import', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 401 }))),
    );
    const user = await importAmex();
    await user.click(await screen.findByRole('button', { name: 'Categorize with AI' }));
    await navigator.clipboard.writeText(KEY);
    await user.click(await screen.findByRole('button', { name: 'Paste key' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('didn’t accept your key');
    expect(screen.getByText('Added 5 transactions.')).toBeVisible();
  });
});
