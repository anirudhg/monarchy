import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

async function openSetup(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  await user.click(await screen.findByRole('button', { name: 'Set up AI' }));
}

beforeEach(() => {
  // Each test starts with an empty phone.
  globalThis.indexedDB = new IDBFactory();
});

describe('AI setup walkthrough', () => {
  it('walks through getting a key, pastes it, and then AI can be turned on', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const ai = await screen.findByRole('switch', { name: 'Categorize with AI' });
    expect(ai).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Set up AI' }));

    expect(await screen.findByText('Step 1 of 5')).toBeVisible();
    expect(screen.getByRole('link', { name: /Open the Claude Console/ })).toHaveAttribute(
      'href',
      'https://platform.claude.com/',
    );
    for (const step of [2, 3, 4, 5]) {
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(await screen.findByText(`Step ${String(step)} of 5`)).toBeVisible();
    }

    // Paste from the clipboard in one tap; the clipboard is cleared afterwards.
    await navigator.clipboard.writeText(`${KEY}\n`);
    await user.click(screen.getByRole('button', { name: 'Paste key' }));
    expect(await screen.findByText('Key ending ••••WXYZ')).toBeVisible();
    // (The test clipboard reports an emptied clipboard as an error.)
    expect(await navigator.clipboard.readText().catch(() => '')).toBe('');
    expect(document.body.textContent).not.toContain('sk-ant');

    await user.click(screen.getByRole('switch', { name: 'Categorize with AI' }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Categorize with AI' })).toBeChecked();
    });

    await user.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(await screen.findByRole('button', { name: 'Set up AI' })).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Categorize with AI' })).not.toBeChecked();
  });

  it('refuses something that isn’t a key, without repeating it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await openSetup(user);
    for (let i = 0; i < 4; i++)
      await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Or type it here'), 'hello there');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/doesn’t look like an Anthropic/);
    expect(alert).not.toHaveTextContent('hello there');
  });

  it('comes back to the same step after the app reopens', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await openSetup(user);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Step 3 of 5')).toBeVisible();
    first.unmount();

    render(<App />);
    expect(await screen.findByText('Step 3 of 5')).toBeVisible();
  });

  it('shows the on-device usage counts', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByText('Usage counts'));
    expect(screen.getByText('Rules created').nextElementSibling?.textContent).toBe('0');
  });
});
