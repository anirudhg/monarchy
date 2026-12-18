import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { loadedPage } from '../test/loaded';
import { openMonarchyDb } from '../storage/db';
import { ensureHousehold } from '../storage/households';
import { readAiKey, saveApiKey } from '../storage/settings';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
const OPENAI_KEY = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-abcd';

beforeEach(() => {
  // Each test starts with an empty phone.
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function openSetup() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  await user.click(await screen.findByRole('button', { name: 'Set up AI' }));
  await screen.findByRole('heading', { name: 'Set up AI' });
  return user;
}

const steps = () => within(screen.getByRole('list', { name: 'Get a key' }));

/**
 * Pastes into the Key field, as iPhone's Paste menu does. The page never reads the clipboard
 * itself: on an iPhone that asks "Allow Paste?" and then fails the first time.
 */
async function pasteKey(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(screen.getByLabelText('Key'));
  await user.paste(text);
}

describe('Set up AI', () => {
  it('is its own page, opened from Settings, with every step on it', async () => {
    const user = await openSetup();
    expect(steps().getAllByRole('listitem')).toHaveLength(4);
    expect(steps().getByText('Optional')).toBeVisible();
    expect(steps().getByText(/Set a \$1 monthly limit/)).toBeVisible();
    const hrefs = steps()
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      'https://platform.claude.com/settings/billing',
      'https://platform.claude.com/settings/workspaces',
      'https://platform.claude.com/spending/spend-limits',
      'https://platform.claude.com/keys/api-keys',
    ]);
    expect(steps().getByText(/identity federation/)).toBeVisible();
    // No switch that does nothing yet.
    expect(screen.queryByRole('switch')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Back to Settings' }));
    expect(await loadedPage('Settings')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Set up AI' })).toBeNull();
  });

  it('on an iPhone, opens the Console in Safari, not the in-app browser', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15',
    );
    await openSetup();
    const billing = steps().getByRole('link', { name: /Open Billing/ });
    expect(billing).toHaveAttribute(
      'href',
      'x-safari-https://platform.claude.com/settings/billing',
    );
    expect(billing).not.toHaveAttribute('target');
  });

  it('saves a key pasted into the field at once, clears the clipboard, and goes back to Settings', async () => {
    const user = await openSetup();
    const read = vi.spyOn(navigator.clipboard, 'readText');
    expect(screen.queryByRole('button', { name: 'Paste key' })).toBeNull();
    await navigator.clipboard.writeText(KEY);
    await pasteKey(user, `${KEY}\n`);

    expect(await screen.findByText('Claude key ••••WXYZ')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(read).not.toHaveBeenCalled();
    // (The test clipboard reports an emptied clipboard as an error.)
    expect(await navigator.clipboard.readText().catch(() => '')).toBe('');
    expect(document.body.textContent).not.toContain('sk-ant-api');

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(await screen.findByRole('button', { name: 'Remove key' }));
    expect(await screen.findByRole('button', { name: 'Set up AI' })).toBeVisible();
  });

  it('asks before removing the key, and Keep it keeps it', async () => {
    const user = await openSetup();
    await pasteKey(user, KEY);
    await screen.findByText('Claude key ••••WXYZ');

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Remove your Claude key?' }));
    expect(
      sheet.getByText('AI stops categorizing new imports. Categories already set stay.'),
    ).toBeVisible();
    await user.click(sheet.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Claude key ••••WXYZ')).toBeVisible();

    const db = await openMonarchyDb();
    const household = await ensureHousehold(db);
    expect(await readAiKey(db, household.id)).toEqual({ apiKey: KEY, provider: 'anthropic' });

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(await screen.findByRole('button', { name: 'Remove key' }));
    expect(await screen.findByRole('button', { name: 'Set up AI' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await readAiKey(db, household.id)).toBeNull();
    db.close();
  });

  it('asks before a new key replaces the saved one, and Keep it keeps the old one', async () => {
    const user = await openSetup();
    // Saved meanwhile, e.g. on Set up AI in another tab.
    const db = await openMonarchyDb();
    const household = await ensureHousehold(db);
    await saveApiKey(db, household.id, KEY);

    await user.click(
      within(screen.getByRole('group', { name: 'AI' })).getByRole('button', { name: 'OpenAI' }),
    );
    await pasteKey(user, OPENAI_KEY);
    const sheet = within(
      await screen.findByRole('dialog', {
        name: 'Replace your Claude key ••••WXYZ with this OpenAI key?',
      }),
    );
    expect(document.body.textContent).not.toContain('sk-proj');
    await user.click(sheet.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Set up AI' })).toBeVisible();
    expect(await readAiKey(db, household.id)).toEqual({ apiKey: KEY, provider: 'anthropic' });

    // Typed works the same way, and a bad key is refused before asking.
    await user.type(screen.getByLabelText('Key'), 'hello there');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn’t look like an OpenAI/);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.clear(screen.getByLabelText('Key'));
    await user.type(screen.getByLabelText('Key'), OPENAI_KEY);
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    await user.click(await screen.findByRole('button', { name: 'Replace key' }));
    expect(await screen.findByText('OpenAI key ••••abcd')).toBeVisible();
    expect(await readAiKey(db, household.id)).toEqual({ apiKey: OPENAI_KEY, provider: 'openai' });
    db.close();
  });

  it('refuses a paste that isn’t a key, without showing or keeping it', async () => {
    const user = await openSetup();
    await pasteKey(user, 'my bank password');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/doesn’t look like an Anthropic/);
    expect(alert).not.toHaveTextContent('my bank password');
    expect(screen.getByLabelText('Key')).toHaveValue('');
    expect(screen.getByRole('heading', { name: 'Set up AI' })).toBeVisible();
  });

  it('takes a typed key too, and refuses something else without repeating it', async () => {
    const user = await openSetup();
    await user.type(screen.getByLabelText('Key'), 'hello there');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/doesn’t look like an Anthropic/);
    expect(alert).not.toHaveTextContent('hello there');

    await user.clear(screen.getByLabelText('Key'));
    await user.type(screen.getByLabelText('Key'), KEY);
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('Claude key ••••WXYZ')).toBeVisible();
  });

  it('starts with Claude, and OpenAI has its own steps, key and name (decision 0034)', async () => {
    const user = await openSetup();
    const choice = within(screen.getByRole('group', { name: 'AI' }));
    expect(choice.getByRole('button', { name: 'Claude' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(choice.getByRole('button', { name: 'OpenAI' }));
    expect(choice.getByRole('button', { name: 'OpenAI' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/OpenAI’s GPT-6 Luna model categorizes new merchants/)).toBeVisible();
    expect(steps().getAllByRole('listitem')).toHaveLength(3);
    expect(steps().getByText(/ChatGPT Pro and Business include API credits/)).toBeVisible();
    expect(steps().getByText(/set a \$1 monthly spend limit on it/)).toBeVisible();
    expect(
      steps()
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      'https://platform.openai.com/settings/organization/billing/overview',
      'https://platform.openai.com/api-keys',
    ]);

    // A Claude key here is refused, saying which it is.
    await pasteKey(user, KEY);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That’s an Anthropic key. Choose Claude above, or paste an OpenAI key.',
    );

    await pasteKey(user, 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-abcd');
    expect(await screen.findByText('OpenAI key ••••abcd')).toBeVisible();
    expect(document.body.textContent).not.toContain('sk-proj');
  });

  it('stays open in its tab, and tapping the tab again closes it', async () => {
    const user = await openSetup();
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Back to Settings' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Set up AI' })).toBeVisible();
  });
});

describe('Settings', () => {
  it('is grouped rows like iOS Settings, with no notes', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await loadedPage('Settings');
    const page = within(screen.getByRole('region', { name: 'Settings' }));
    // Rows under headings, so they don't run together: Categories, Rules and Tags under
    // Organize, Paychecks under Income, each opening its own page.
    const section = (name: string) =>
      within(page.getByRole('region', { name }))
        .getAllByRole('button')
        .map((b) => b.textContent);
    expect(section('Organize')).toEqual(['Categories', 'Rules', 'Tags']);
    expect(section('Income')).toEqual(['Paychecks']);
    expect(page.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Organize',
      'Income',
      'AI',
      'About',
    ]);
    expect(page.getByRole('heading', { name: 'AI' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Set up AI' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Usage' })).toBeVisible();
    expect(page.queryByRole('heading', { level: 3 })).toBeNull();
    expect(page.queryByRole('group')).toBeNull();
    for (const p of page.queryAllByRole('paragraph')) expect(p).not.toHaveClass('muted');
  });

  it('opens Usage as its own page, with the on-device counts in groups', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Usage' }));
    const page = within(await screen.findByRole('region', { name: 'Usage' }));
    const rules = within(page.getByRole('region', { name: 'Rules' }));
    expect(rules.getByText('Rules created').nextElementSibling?.textContent).toBe('0');
    const picking = within(page.getByRole('region', { name: 'Picking a category' }));
    expect(picking.getByText('Picked a guess')).toBeVisible();
    // No AI picks yet, so no AI section.
    expect(page.queryByRole('region', { name: 'AI picks you changed' })).toBeNull();
    expect(page.queryByText(/never sent anywhere/)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Back to Settings' }));
    expect(await loadedPage('Settings')).toBeVisible();
  });
});
