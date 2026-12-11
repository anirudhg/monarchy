import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type * as DbModule from '../storage/db';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

vi.mock('../storage/db', async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    openMonarchyDb: () => Promise.reject(new actual.MigrationFailedError(3, new Error('boom'))),
  };
});

describe('App when an update fails', () => {
  it('says the data is unchanged, not that storage is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t update your data');
    expect(alert).toHaveTextContent('Your data is unchanged');
    expect(alert).not.toHaveTextContent('Can’t open storage');
  });
});
