import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

describe('App', () => {
  it('renders the shell with build version and storage status', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Monarchy' })).toBeInTheDocument();
    expect(screen.getByTestId('version')).toHaveTextContent(/^v\d+\.\d+\.\d+ · \w+/);
    // jsdom has no StorageManager.persist
    expect(await screen.findByTestId('persistence')).toHaveTextContent('not supported');
  });
});
