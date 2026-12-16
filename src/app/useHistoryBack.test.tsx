import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useHistoryBack } from './useHistoryBack';

/** A history that pops synchronously, so each step can be checked. */
function fakeHistory() {
  const target = new EventTarget();
  const entries: unknown[] = [null];
  const pushState = vi.fn((state: unknown) => {
    entries.push(state);
  });
  const go = vi.fn((delta: number) => {
    entries.splice(entries.length + delta);
    target.dispatchEvent(new Event('popstate'));
  });
  const systemBack = () => {
    act(() => {
      entries.pop();
      target.dispatchEvent(new Event('popstate'));
    });
  };
  return {
    // Only pushState and go are used.
    history: { pushState, go } as unknown as History,
    pushState,
    go,
    target,
    entries,
    systemBack,
  };
}

describe('useHistoryBack', () => {
  it('adds an entry per page opened, and System Back closes the top page', () => {
    const { history, go, target, entries, systemBack } = fakeHistory();
    let depth = 0;
    const onBack = vi.fn(() => {
      depth -= 1;
    });
    const { rerender } = renderHook(() => {
      useHistoryBack(depth, onBack, true, history, target);
    });
    depth = 2;
    rerender();
    expect(entries).toHaveLength(3);

    systemBack();
    expect(onBack).toHaveBeenCalledOnce();
    rerender();
    // The app's close matched the pop, so nothing more comes off.
    expect(entries).toHaveLength(2);
    expect(go).not.toHaveBeenCalled();
  });

  it('takes entries off when pages close in the app, without closing another', () => {
    const { history, go, target, entries } = fakeHistory();
    let depth = 2;
    const onBack = vi.fn();
    const { rerender } = renderHook(() => {
      useHistoryBack(depth, onBack, true, history, target);
    });
    // The back link, or switching to a tab with no pages open.
    depth = 0;
    rerender();
    expect(go).toHaveBeenCalledWith(-2);
    expect(entries).toHaveLength(1);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('does nothing when off, as on iPhones', () => {
    const { history, pushState, target } = fakeHistory();
    renderHook(() => {
      useHistoryBack(3, vi.fn(), false, history, target);
    });
    expect(pushState).not.toHaveBeenCalled();
  });
});
