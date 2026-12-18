import { useEffect, useId, useRef, type ReactNode } from 'react';

// Sheets open at once (one can open over another); the page behind holds still while any is.
let openSheets = 0;

/**
 * A bottom sheet: a modal panel for a short task. Escape or tapping outside
 * closes it; focus moves into it on open and back to where it was on close. It lands on the
 * panel, not a field, since iOS opens the keyboard or a menu for a focused field: a field that
 * should take typing straight away (a search) asks with `data-autofocus`.
 * The page behind doesn't scroll while it's open, and it fits the part of the screen you
 * can see: iOS shrinks only that when the keyboard opens, leaving the page's layout (and a
 * sheet pinned to its bottom) under the keyboard.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    openSheets += 1;
    root.classList.add('sheet-open');
    const viewport = window.visualViewport;
    const fit = () => {
      const element = backdrop.current;
      if (!element || !viewport) return;
      // iOS 26 can leave a stale offset behind once the keyboard closes; the visible part
      // never sits lower than the bottom of the page's layout. The layout's height: some iOS
      // versions shrink innerHeight to the visible part while the keyboard is open, which would
      // throw away a real pan down to a low field and leave the sheet half off the top.
      const layout = Math.max(window.innerHeight, document.documentElement.clientHeight);
      const top = Math.max(0, Math.min(viewport.offsetTop, layout - viewport.height));
      element.style.top = `${String(top)}px`;
      element.style.height = `${String(viewport.height)}px`;
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      openSheets -= 1;
      if (openSheets === 0) root.classList.remove('sheet-open');
    };
  }, []);

  useEffect(() => {
    // On the document, not the sheet: focus can leave the sheet (a button disables itself while saving).
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    const field = panel.current?.querySelector<HTMLElement>('[data-autofocus]');
    (field ?? panel.current)?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  return (
    <div
      ref={backdrop}
      className="sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="sheet-title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
