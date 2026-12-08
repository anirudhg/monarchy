import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UpdatePrompt } from './UpdateBanner';

vi.mock('virtual:pwa-register/react', () => ({ useRegisterSW: vi.fn() }));

describe('UpdatePrompt', () => {
  it('describes the pending version and only updates when tapped', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ version: '0.2.0', commit: 'def5678', message: 'Add CSV import' }),
      })),
    );
    const onUpdate = vi.fn();
    render(<UpdatePrompt onUpdate={onUpdate} />);

    expect(screen.getByText('Update available')).toBeInTheDocument();
    expect(await screen.findByText(/v0\.2\.0 \(def5678\): Add CSV import/)).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(onUpdate).toHaveBeenCalledOnce();
  });
});
