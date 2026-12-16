import { useEffect, useState, type DependencyList } from 'react';

export type AsyncState<T> =
  { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; value: T };

type Settled<T> = Exclude<AsyncState<T>, { status: 'loading' }>;

function sameDeps(a: DependencyList, b: DependencyList): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/**
 * Run an async load when deps change. Results are tagged with the deps they
 * were loaded for, so a stale result is never shown: while a newer load is
 * running, the state is 'loading'. With `keepPrevious`, the last result stays
 * on screen instead (for reloading after an edit without a flash).
 */
export function useAsync<T>(
  load: () => Promise<T>,
  deps: DependencyList,
  { keepPrevious = false }: { keepPrevious?: boolean } = {},
): AsyncState<T> {
  const [result, setResult] = useState<{ deps: DependencyList; state: Settled<T> } | null>(null);

  useEffect(() => {
    const run = { cancelled: false };
    load().then(
      (value) => {
        if (!run.cancelled) setResult({ deps, state: { status: 'ready', value } });
      },
      (error: unknown) => {
        console.error(error);
        if (!run.cancelled) setResult({ deps, state: { status: 'error', error } });
      },
    );
    return () => {
      run.cancelled = true;
    };
    // The caller owns the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  if (!result) return { status: 'loading' };
  if (!sameDeps(result.deps, deps) && !(keepPrevious && result.state.status === 'ready')) {
    return { status: 'loading' };
  }
  return result.state;
}

/** A failed load as an Error, to throw for PageBoundary. */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
