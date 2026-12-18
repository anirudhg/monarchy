import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Loading, SHOW_AFTER_MS, Skeleton } from './Loading';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Loading', () => {
  it('shows the real heading at once, and shapes only once loading takes a moment', () => {
    render(<Loading title="Transactions" shape="transactions" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Transactions' })).toBeInTheDocument();
    // Most loads finish before anyone would notice: nothing flashes.
    act(() => {
      vi.advanceTimersByTime(SHOW_AFTER_MS - 1);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    // VoiceOver hears it; on screen there are only shapes.
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(document.querySelectorAll('.skeleton-row')).toHaveLength(6);
  });

  it('holds a shape for the heading when the page doesn’t know it yet', () => {
    render(<Loading shape="accounts" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(SHOW_AFTER_MS);
    });
    expect(document.querySelector('.skeleton-heading')).toBeInTheDocument();
    expect(document.querySelectorAll('.skeleton-card')).toHaveLength(2);
  });

  it('marks the page as busy', () => {
    render(<Loading title="Reports" shape="report" />);
    expect(screen.getByRole('heading', { name: 'Reports' }).closest('section')).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});

describe('Skeleton', () => {
  it('draws each page’s shape', () => {
    const count = (shape: Parameters<typeof Skeleton>[0]['shape'], part: string) => {
      const view = render(<Skeleton shape={shape} />);
      act(() => {
        vi.advanceTimersByTime(SHOW_AFTER_MS);
      });
      const n = document.querySelectorAll(part).length;
      view.unmount();
      return n;
    };
    expect(count('report', '.skeleton-bar')).toBe(5);
    expect(count('rows', '.skeleton-group .skeleton-line')).toBe(4);
    expect(count('field', '.skeleton-field')).toBe(1);
  });
});
