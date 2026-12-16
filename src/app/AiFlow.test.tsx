import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import amexCsv from '../import/fixtures/amex.csv?raw';
import chaseCardCsv from '../import/fixtures/chase-card.csv?raw';
import { answerRequest, streamedAnswers } from '../test/fakeClaude';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
type User = ReturnType<typeof userEvent.setup>;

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

async function importFile(user: User, name: string, csv: string) {
  // Twice: the second tap goes back to the top of Accounts, past an earlier import.
  await user.click(screen.getByRole('button', { name: 'Accounts' }));
  await user.click(screen.getByRole('button', { name: 'Accounts' }));
  await user.click(await screen.findByRole('button', { name: /^Import (more )?statements$/ }));
  await userEvent.upload(screen.getByLabelText<HTMLInputElement>(/Choose CSV files/), [
    new File([csv], name, { type: 'text/csv' }),
  ]);
  await user.click(await screen.findByRole('button', { name: /^Import \d+ transactions$/ }));
  await screen.findByText(/^Added \d+ transactions\.$/);
}

async function importAmex() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole('button', { name: 'Import statements' });
  await importFile(user, 'activity.csv', amexCsv);
  return user;
}

const importChase = (user: User) =>
  importFile(user, 'Chase1234_Activity20261101_20261231_20261209.CSV', chaseCardCsv);

async function pasteNewKey(user: User, from: string) {
  expect(await screen.findByRole('heading', { name: 'Set up AI' })).toBeVisible();
  expect(screen.getByRole('button', { name: `Back to ${from}` })).toBeVisible();
  await navigator.clipboard.writeText(KEY);
  await user.click(screen.getByRole('button', { name: 'Paste key' }));
}

async function turnOnWithNewKey(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Turn on' }));
  await pasteNewKey(user, 'Import');
}

const SWITCH = { name: 'Categorize new imports with AI' };

async function aiSwitch(user: User) {
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  return screen.findByRole('switch', SWITCH);
}

/** The banner above the tabs, once it has appeared. */
const banner = async () => within(await screen.findByRole('region', { name: 'AI categorizing' }));

describe('AI after an import', () => {
  it('offers AI; Turn on sets up a key, categorizes, and covers later imports', async () => {
    const claude = fakeClaude();
    const user = await importAmex();
    expect(await screen.findByText('Let AI categorize these 5, and future imports?')).toBeVisible();
    await turnOnWithNewKey(user);

    expect(await (await banner()).findByText('AI categorized 4 transactions.')).toBeVisible();
    expect((await banner()).getByText('1 left uncategorized: AI wasn’t sure.')).toBeVisible();
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
    // Only merchant names and the bank's categories went out: no amounts or dates.
    expect(claude.bodies[0]).not.toMatch(/112\.8|11280|2026-12-01|activity\.csv/);

    await user.click((await banner()).getByRole('button', { name: 'See' }));
    expect(await screen.findByRole('heading', { name: 'Transactions' })).toBeVisible();
    expect(await screen.findByRole('button', { name: /^Whole Foods.*Groceries/ })).toBeVisible();
    // Rows don't say which picks came from AI.
    expect(screen.queryByText(/· AI/)).toBeNull();
    // Seeing the result clears the banner.
    expect(screen.queryByRole('region', { name: 'AI categorizing' })).toBeNull();
    expect(await aiSwitch(user)).toBeChecked();

    // The next import is categorized without asking.
    await importChase(user);
    expect(await (await banner()).findByText('AI categorized 6 transactions.')).toBeVisible();
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
  });

  it('after Not now, offers again on the next import, and the line on Transactions runs AI once', async () => {
    const claude = fakeClaude();
    const user = await importAmex();
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
    // Every import offers AI until it's on (the user's choice, 2026-12-16).
    await importChase(user);
    expect(await screen.findByText('Let AI categorize these 6, and future imports?')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Let AI categorize/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'AI categorizing' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    // AI was off at import, so the bank's category filed 5 of the Chase rows.
    expect(await screen.findByText('6 uncategorized AI hasn’t tried yet')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Categorize with AI' }));
    await pasteNewKey(user, 'Transactions');
    expect(await (await banner()).findByText('AI categorized 5 transactions.')).toBeVisible();
    // Delta came back unsure, so nothing is left for AI to try.
    await vi.waitFor(() => {
      expect(screen.queryByText(/AI hasn’t tried yet/)).toBeNull();
    });
    expect(claude.fetchFn).toHaveBeenCalledTimes(1);

    // Moving one of AI's picks elsewhere is logged.
    const dialog = () => within(screen.getByRole('dialog'));
    await user.click(await screen.findByRole('button', { name: /^Whole Foods.*Groceries/ }));
    await user.click(dialog().getByRole('button', { name: 'Category: Groceries' }));
    await user.click(dialog().getByRole('button', { name: 'Restaurants & Bars' }));
    const offer = await screen.findByRole('dialog', { name: 'Make a rule from this?' });
    await user.click(within(offer).getByRole('button', { name: 'Not now' }));

    expect(await aiSwitch(user)).not.toBeChecked();
    // Logged by month on the Usage page: AI's picks, and how many you changed.
    await user.click(screen.getByRole('button', { name: 'Usage' }));
    const log = within(await screen.findByRole('region', { name: 'AI picks you changed' }));
    expect(log.getByText('1 of 5 (20%)')).toBeVisible();
  });

  it('turning the switch on offers to categorize what’s uncategorized now', async () => {
    fakeClaude();
    const user = await importAmex();
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Set up AI' }));
    await pasteNewKey(user, 'Settings');

    const toggle = await screen.findByRole('switch', SWITCH);
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(
      await screen.findByText('Also categorize the 5 uncategorized transactions now?'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Categorize now' }));
    expect(await (await banner()).findByText('AI categorized 4 transactions.')).toBeVisible();
    expect(screen.queryByText(/Also categorize/)).toBeNull();

    await user.click(screen.getByRole('switch', SWITCH));
    await vi.waitFor(() => {
      expect(screen.getByRole('switch', SWITCH)).not.toBeChecked();
    });
  });

  it('shows progress, keeps going when you leave the page, and tells you when it’s done', async () => {
    const claude = fakeClaude({ hold: true });
    const user = await importAmex();
    await turnOnWithNewKey(user);

    expect(
      await (await banner()).findByText('Categorizing with AI… 0 of 5 merchants'),
    ).toBeVisible();
    expect((await banner()).getByRole('progressbar')).toHaveAttribute('max', '5');
    expect(
      (await banner()).getByText('Keep Monarchy open until it’s done. Other tabs are fine.'),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    claude.release();
    expect(await (await banner()).findByText('AI categorized 4 transactions.')).toBeVisible();
    await user.click((await banner()).getByRole('button', { name: 'See' }));
    expect(await screen.findByRole('button', { name: /^Whole Foods.*Groceries/ })).toBeVisible();
  });

  it('explains an error from Claude, and can try again', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })));
    vi.stubGlobal('fetch', fetchFn);
    const user = await importAmex();
    await turnOnWithNewKey(user);
    expect(await (await banner()).findByRole('alert')).toHaveTextContent('didn’t accept your key');
    expect(screen.getByText('Added 5 transactions.')).toBeVisible();
    expect((await banner()).getByRole('button', { name: 'Dismiss' })).toBeVisible();

    await user.click((await banner()).getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });
  });
});
