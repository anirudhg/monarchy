import { useEffect, useState, type ReactNode } from 'react';

/** Quicker than this, a load just appears: shapes that flash and go are worse than nothing. */
export const SHOW_AFTER_MS = 200;

/** What each page looks like while it loads, roughly where its content will be. */
export type LoadingShape = 'accounts' | 'transactions' | 'report' | 'rows' | 'field';

const repeat = (count: number, draw: (i: number) => ReactNode) =>
  Array.from({ length: count }, (_, i) => draw(i));

const SHAPES: Record<LoadingShape, () => ReactNode> = {
  accounts: () =>
    repeat(2, (i) => (
      <div key={i} className="skeleton-card">
        <div className="skeleton-line" />
        <div className="skeleton-line skeleton-short" />
      </div>
    )),
  transactions: () => (
    <>
      <div className="skeleton-field" />
      <div className="skeleton-line skeleton-short" />
      {repeat(6, (i) => (
        <div key={i} className="skeleton-row">
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-short" />
        </div>
      ))}
    </>
  ),
  report: () => (
    <>
      <div className="skeleton-segmented" />
      <div className="skeleton-segmented" />
      <div className="skeleton-total" />
      {repeat(5, (i) => (
        <div key={i} className="skeleton-bar" />
      ))}
    </>
  ),
  rows: () => (
    <div className="skeleton-group">
      {repeat(4, (i) => (
        <div key={i} className="skeleton-line" />
      ))}
    </div>
  ),
  field: () => (
    <>
      <div className="skeleton-line skeleton-short" />
      <div className="skeleton-field" />
    </>
  ),
};

function useShownAfter(ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setShown(true);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [ms]);
  return shown;
}

/** Grey shapes where a page's content will be, once loading takes a moment. */
export function Skeleton({ shape, heading = false }: { shape: LoadingShape; heading?: boolean }) {
  const shown = useShownAfter(SHOW_AFTER_MS);
  if (!shown) return null;
  return (
    <div className="skeleton" role="status">
      <span className="skeleton-label">Loading</span>
      {heading && <div className="skeleton-heading" />}
      {SHAPES[shape]()}
    </div>
  );
}

/**
 * A page while it loads: its real heading at once, so nothing moves when the content arrives,
 * or a shape for it when the heading comes from the data.
 */
export function Loading({ title, shape }: { title?: string; shape: LoadingShape }) {
  return (
    <section aria-busy="true">
      {title !== undefined && <h1>{title}</h1>}
      <Skeleton shape={shape} heading={title === undefined} />
    </section>
  );
}
