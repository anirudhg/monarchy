import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

describe('App', () => {
  it('opens storage, then shows home with build version and storage status', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Monarchy' })).toBeInTheDocument();
    expect(screen.getByTestId('version')).toHaveTextContent(/^v\d+\.\d+\.\d+ · \w+/);
    // jsdom has no StorageManager.persist
    expect(await screen.findByTestId('persistence')).toHaveTextContent('not supported');
  });

  it('shows the seeded categories', async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Categories' }));
    expect(await screen.findByText('Food & Dining')).toBeInTheDocument();
    expect(screen.getByText('College Savings (529)')).toBeInTheDocument();
  });

  it('says so plainly when storage can’t open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = globalThis.indexedDB;
    // @ts-expect-error simulating a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      render(<App />);
      expect(await screen.findByRole('alert')).toHaveTextContent('Can’t open storage');
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    } finally {
      globalThis.indexedDB = original;
    }
  });
});
