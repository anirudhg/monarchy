import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Sheet } from './Sheet';

class FakeViewport extends EventTarget {
  height = 500;
  offsetTop = 0;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'visualViewport');
});

describe('Sheet', () => {
  it('holds the page behind still while open', () => {
    const view = render(
      <Sheet title="Pick" onClose={() => {}}>
        <p>Inside</p>
      </Sheet>,
    );
    expect(document.documentElement).toHaveClass('sheet-open');
    view.unmount();
    expect(document.documentElement).not.toHaveClass('sheet-open');
  });

  it('fits above the keyboard, following the part of the screen you can see', () => {
    const viewport = new FakeViewport();
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
    render(
      <Sheet title="Pick" onClose={() => {}}>
        <input aria-label="Search" />
      </Sheet>,
    );
    const backdrop = screen.getByRole('dialog').parentElement;
    expect(backdrop?.style.height).toBe('500px');

    // The keyboard opens: less to see, and iOS pans down to the focused box.
    viewport.height = 300;
    viewport.offsetTop = 40;
    act(() => {
      viewport.dispatchEvent(new Event('resize'));
    });
    expect(backdrop?.style.height).toBe('300px');
    expect(backdrop?.style.top).toBe('40px');

    // The keyboard closes, but iOS 26 can leave the offset behind: there's nothing above to pan
    // past, so the sheet stays on the screen.
    viewport.height = window.innerHeight;
    viewport.offsetTop = 300;
    act(() => {
      viewport.dispatchEvent(new Event('resize'));
    });
    expect(backdrop?.style.top).toBe('0px');
  });

  it('moves focus into the sheet, onto a field only when it asks', () => {
    const first = render(
      <Sheet title="Rule" onClose={() => {}}>
        <select aria-label="Match">
          <option>contains</option>
        </select>
      </Sheet>,
    );
    // iOS opens a menu or the keyboard for a focused field.
    expect(screen.getByRole('dialog')).toHaveFocus();
    first.unmount();

    render(
      <Sheet title="Category" onClose={() => {}}>
        <button type="button">Back</button>
        <input aria-label="Search" data-autofocus />
      </Sheet>,
    );
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
  });
});
