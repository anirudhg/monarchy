import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageBoundary } from './PageBoundary';

function Broken({ broken }: { broken: boolean }) {
  if (broken) throw new RangeError('Not a safe integer');
  return <p>Fine</p>;
}

describe('PageBoundary (audit F2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a page that failed, with a way back, instead of blanking the app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onBack = vi.fn();
    render(
      <PageBoundary resetKey={1} back={{ label: 'Accounts', onBack }}>
        <Broken broken />
      </PageBoundary>,
    );
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Accounts' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('tries the page again when the data changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <PageBoundary resetKey={1}>
        <Broken broken />
      </PageBoundary>,
    );
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    rerender(
      <PageBoundary resetKey={2}>
        <Broken broken={false} />
      </PageBoundary>,
    );
    expect(screen.getByText('Fine')).toBeVisible();
  });
});
