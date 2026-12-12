import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

beforeEach(() => {
  // Each test starts with an empty phone.
  globalThis.indexedDB = new IDBFactory();
});

async function openSettings() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  await screen.findByRole('heading', { name: 'AI categories' });
  return user;
}

describe('Settings: adding a Claude key', () => {
  it('lists every step on one page, each opening one Console page', async () => {
    await openSettings();
    const steps = within(screen.getByRole('list', { name: 'Get a key' }));
    expect(steps.getAllByRole('listitem')).toHaveLength(3);
    expect(steps.getByRole('link', { name: /Open Billing/ })).toHaveAttribute(
      'href',
      'https://platform.claude.com/settings/billing',
    );
    expect(steps.getByRole('link', { name: /Open API keys/ })).toHaveAttribute(
      'href',
      'https://platform.claude.com/keys/api-keys',
    );
    // iOS opens outside links in an in-app browser; these ask for Safari instead (undocumented).
    expect(
      steps.getAllByRole('link', { name: 'Open in Safari' }).map((a) => a.getAttribute('href')),
    ).toEqual([
      'x-safari-https://platform.claude.com/settings/billing',
      'x-safari-https://platform.claude.com/keys/api-keys',
    ]);
    // No switch that does nothing yet.
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('pastes the key in one tap, clears the clipboard, and can remove it', async () => {
    const user = await openSettings();
    await navigator.clipboard.writeText(`${KEY}\n`);
    await user.click(screen.getByRole('button', { name: 'Paste key' }));

    expect(await screen.findByText('Claude key ••••WXYZ')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Get a key' })).toBeNull();
    // (The test clipboard reports an emptied clipboard as an error.)
    expect(await navigator.clipboard.readText().catch(() => '')).toBe('');
    expect(document.body.textContent).not.toContain('sk-ant-api');

    await user.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(await screen.findByRole('button', { name: 'Paste key' })).toBeVisible();
  });

  it('says so when nothing is copied yet', async () => {
    const user = await openSettings();
    await navigator.clipboard.writeText('  ');
    await user.click(screen.getByRole('button', { name: 'Paste key' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing copied yet');
  });

  it('takes a typed key too, and refuses something else without repeating it', async () => {
    const user = await openSettings();
    await user.click(screen.getByText('Or type it'));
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

  it('shows the on-device usage counts', async () => {
    const user = await openSettings();
    await user.click(screen.getByText('Usage counts'));
    expect(screen.getByText('Rules created').nextElementSibling?.textContent).toBe('0');
  });
});
