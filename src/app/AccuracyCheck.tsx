import { useState, type ReactNode } from 'react';
import type { Household } from '../domain/model';
import { checkAccuracy, countCheckable, type AccuracyResult, type AiProgress } from '../storage/ai';
import { listCategoryTree } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';
import { aiErrorMessage } from './useAiJob';

type State =
  | { kind: 'idle' }
  | { kind: 'confirm'; merchants: number }
  | { kind: 'running'; progress: AiProgress | null }
  | { kind: 'done'; result: AccuracyResult; names: ReadonlyMap<string, string> }
  | { kind: 'failed'; message: string };

const percent = (part: number, whole: number) =>
  whole === 0 ? '0%' : `${String(Math.round((part / whole) * 100))}%`;

/**
 * Settings: ask AI about merchants you already filed and compare (decision 0014).
 * Nothing is saved or changed. Short (up to 2 requests), so it runs here, not as a
 * background job.
 */
export function AccuracyCheck({ db, household }: { db: MonarchyDb; household: Household }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function prepare() {
    try {
      setState({ kind: 'confirm', merchants: await countCheckable(db, household.id) });
    } catch (e) {
      setState({ kind: 'failed', message: aiErrorMessage(e) });
    }
  }

  async function run() {
    setState({ kind: 'running', progress: null });
    try {
      const result = await checkAccuracy(db, household.id, (progress) => {
        setState({ kind: 'running', progress });
      });
      const tree = await listCategoryTree(db, household.id);
      const names = new Map(tree.flatMap((e) => e.subcategories.map((s) => [s.id, s.name])));
      setState({ kind: 'done', result, names });
    } catch (e) {
      setState({ kind: 'failed', message: aiErrorMessage(e) });
    }
  }

  const reset = (
    <button
      type="button"
      className="secondary"
      onClick={() => {
        setState({ kind: 'idle' });
      }}
    >
      Done
    </button>
  );

  return (
    <section aria-label="Accuracy check" className="accuracy">
      {state.kind === 'idle' && (
        <button type="button" className="secondary" onClick={() => void prepare()}>
          Check accuracy
        </button>
      )}
      {state.kind === 'confirm' &&
        (state.merchants === 0 ? (
          <>
            <p className="muted small">File a few transactions yourself first, then check.</p>
            {reset}
          </>
        ) : (
          <>
            <p>
              AI will look at {state.merchants.toLocaleString()} merchant
              {state.merchants === 1 ? '' : 's'} you’ve filed. Nothing changes.
            </p>
            <p className="muted small">Uses your Claude credit: usually a few cents.</p>
            <button type="button" onClick={() => void run()}>
              Start
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setState({ kind: 'idle' });
              }}
            >
              Cancel
            </button>
          </>
        ))}
      {state.kind === 'running' && (
        <>
          <p>
            Checking…
            {state.progress &&
              ` ${state.progress.done.toLocaleString()} of ${state.progress.total.toLocaleString()} merchants`}
          </p>
          <progress max={state.progress?.total ?? 1} value={state.progress?.done ?? undefined} />
          <p className="muted small">Keep Monarchy open until it’s done.</p>
        </>
      )}
      {state.kind === 'done' && <Result result={state.result} names={state.names} reset={reset} />}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{state.message}</p>
          <button type="button" onClick={() => void prepare()}>
            Try again
          </button>
          {reset}
        </>
      )}
    </section>
  );
}

function Result({
  result,
  names,
  reset,
}: {
  result: AccuracyResult;
  names: ReadonlyMap<string, string>;
  reset: ReactNode;
}) {
  const { total, agreed, unsure, misses } = result;
  const name = (id: string) => names.get(id) ?? 'a deleted category';
  return (
    <>
      <p>
        <strong>
          AI agreed on {agreed.toLocaleString()} of {total.toLocaleString()} (
          {percent(agreed, total)}).
        </strong>
      </p>
      <p>
        Unsure on {unsure.toLocaleString()} ({percent(unsure, total)}).
      </p>
      <p className="muted small">Target: agree on 9 in 10, unsure on fewer than 1 in 5.</p>
      {misses.length > 0 && (
        <details>
          <summary>Where AI disagreed ({misses.length.toLocaleString()})</summary>
          <ul className="plain-list misses">
            {misses.map((m) => (
              <li key={m.merchant}>
                <div>{m.merchant}</div>
                <div className="muted small">
                  You: {name(m.yours)} · AI: {name(m.ai)}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {reset}
    </>
  );
}
