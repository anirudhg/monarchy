import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import { answerRequest, streamedAnswers } from '../test/fakeClaude';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

/** Whole Foods is groceries, Delta is unsure, the rest shopping. */
const pick = (merchant: string) =>
  /whole foods/i.test(merchant) ? 'groceries' : /delta/i.test(merchant) ? 'unsure' : 'shopping';

/** A fake Anthropic API. With `hold`, replies wait until `release()` is called. */
function fakeClaude({ hold = false } = {}) {
  const bodies: string[] = [];
  let release: () => void = () => undefined;
  const gate = hold
    ? new Promise<void>((resolve) => {
        release = resolve;
      })
    : Promise.resolve();
  const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    bodies.push(body);
    await gate;
    return streamedAnswers(answerRequest(body, pick));
  });
  vi.stubGlobal('fetch', fetchFn);
  return {
    fetchFn,
    bodies,
    release: () => {
      release();
    },
  };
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

async function categorizeWithNewKey(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Categorize with AI' }));
  expect(await screen.findByRole('heading', { name: 'Set up AI' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Back to Import' })).toBeVisible();
  await navigator.clipboard.writeText(KEY);
  await user.click(screen.getByRole('button', { name: 'Paste key' }));
}

/** The banner above the tabs, once it has appeared. */
const banner = async () => within(await screen.findByRole('region', { name: 'AI categorizing' }));

describe('AI after an import', () => {
  it('offers AI, sets up a key on the way, categorizes, and says when it’s done', async () => {
    const claude = fakeClaude();
    const user = await importAmex();
    expect(
      await screen.findByText('Let AI categorize the 5 uncategorized transactions?'),
    ).toBeVisible();
    await categorizeWithNewKey(user);

    expect(await (await banner()).findByText('AI categorized 4 transactions.')).toBeVisible();
    expect((await banner()).getByText('1 left uncategorized: AI wasn’t sure.')).toBeVisible();
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
    expect(claude.fetchFn).toHaveBeenCalledTimes(1);
    // Only merchant names and the bank's categories went out: no amounts or dates.
    expect(claude.bodies[0]).not.toMatch(/112\.8|11280|2026-12-01|activity\.csv/);

    await user.click((await banner()).getByRole('button', { name: 'See' }));
    expect(await screen.findByRole('heading', { name: 'Transactions' })).toBeVisible();
    expect(await screen.findByText(/Groceries · AI/)).toBeVisible();
    // Seeing the result clears the banner.
    expect(screen.queryByRole('region', { name: 'AI categorizing' })).toBeNull();
  });

  it('shows progress, keeps going when you leave the page, and tells you when it’s done', async () => {
    const claude = fakeClaude({ hold: true });
    const user = await importAmex();
    await categorizeWithNewKey(user);

    expect(
      await (await banner()).findByText('Categorizing with AI… 0 of 5 merchants'),
    ).toBeVisible();
    expect((await banner()).getByRole('progressbar')).toHaveAttribute('max', '5');
    expect(
      (await banner()).getByText('Keep Monarchy open until it’s done. Other tabs are fine.'),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Home' }));
    claude.release();
    expect(await (await banner()).findByText('AI categorized 4 transactions.')).toBeVisible();
    await user.click((await banner()).getByRole('button', { name: 'See' }));
    expect(await screen.findByText(/Groceries · AI/)).toBeVisible();
  });

  it('Not now hides the offer', async () => {
    fakeClaude();
    const user = await importAmex();
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
  });

  it('explains an error from Claude, and can try again', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })));
    vi.stubGlobal('fetch', fetchFn);
    const user = await importAmex();
    await categorizeWithNewKey(user);
    expect(await (await banner()).findByRole('alert')).toHaveTextContent('didn’t accept your key');
    expect(screen.getByText('Added 5 transactions.')).toBeVisible();
    expect((await banner()).getByRole('button', { name: 'Dismiss' })).toBeVisible();

    await user.click((await banner()).getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });
  });
});
