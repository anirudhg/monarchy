import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

describe('settings', () => {
  it('adds an API key, turns AI on, and removing the key turns it off', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));

    const ai = await screen.findByRole('switch', { name: 'File with AI' });
    expect(ai).not.toBeChecked();
    expect(ai).toBeDisabled();

    await user.type(screen.getByLabelText('API key'), 'not a key');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn’t look like an Anthropic/);

    await user.clear(screen.getByLabelText('API key'));
    await user.type(screen.getByLabelText('API key'), KEY);
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('Key ending ••••WXYZ')).toBeVisible();
    expect(screen.queryByDisplayValue(KEY)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-ant');

    await user.click(screen.getByRole('switch', { name: 'File with AI' }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'File with AI' })).toBeChecked();
    });

    await user.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(await screen.findByLabelText('API key')).toBeVisible();
    expect(screen.getByRole('switch', { name: 'File with AI' })).not.toBeChecked();
  });

  it('shows the on-device usage counts', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByText('Usage counts'));
    expect(screen.getByText('Rules created').nextElementSibling?.textContent).toBe('0');
  });
});
