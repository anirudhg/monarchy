import { useState } from 'react';
import { AiError } from '../ai/categorize';
import type { Household } from '../domain/model';
import { categorizeWithAi, countUncategorized, type AiResult } from '../storage/ai';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, SettingsError } from '../storage/settings';
import { useAsync } from './useAsync';

type State =
  | { name: 'offer'; error: string | null }
  | { name: 'working' }
  | { name: 'done'; result: AiResult }
  | { name: 'hidden' };

const transactions = (n: number) => `${n.toLocaleString()} transaction${n === 1 ? '' : 's'}`;

/**
 * After an import: offer to categorize what's still uncategorized with AI. With no key
 * yet, it opens "Set up AI" first and carries on once a key is saved.
 */
export function AiOffer({
  db,
  household,
  onSetUpAi,
  onCategorized,
}: {
  db: MonarchyDb;
  household: Household;
  /** Opens "Set up AI"; `then` runs once a key is saved. */
  onSetUpAi: (then: () => void) => void;
  onCategorized: () => void;
}) {
  const [state, setState] = useState<State>({ name: 'offer', error: null });
  const [keySaved, setKeySaved] = useState(false);
  const data = useAsync(async () => {
    const [count, settings] = await Promise.all([
      countUncategorized(db, household.id),
      getSettingsSummary(db, household.id),
    ]);
    return { count, hasKey: settings.keyHint !== null };
  }, [db, household.id]);

  if (data.status !== 'ready' || data.value.count === 0 || state.name === 'hidden') return null;

  async function categorize() {
    setState({ name: 'working' });
    try {
      const result = await categorizeWithAi(db, household.id);
      onCategorized();
      setState({ name: 'done', result });
    } catch (e) {
      const known = e instanceof AiError || e instanceof SettingsError;
      setState({ name: 'offer', error: known ? e.message : 'Something went wrong. Try again.' });
    }
  }

  if (state.name === 'working') {
    return (
      <div className="card" role="status">
        <p>Categorizing with AI…</p>
      </div>
    );
  }

  if (state.name === 'done') {
    const { categorized, unsure } = state.result;
    return (
      <div className="card" role="status">
        <p>
          <strong>AI categorized {transactions(categorized)}.</strong>
        </p>
        {unsure > 0 && (
          <p className="muted">{unsure.toLocaleString()} left uncategorized: AI wasn’t sure.</p>
        )}
      </div>
    );
  }

  const { count } = data.value;
  const hasKey = data.value.hasKey || keySaved;
  return (
    <div className="card">
      <p>
        <strong>
          Let AI categorize the {count.toLocaleString()} uncategorized transaction
          {count === 1 ? '' : 's'}?
        </strong>
      </p>
      <p className="muted small">
        Only merchant names and categories are sent to Claude, using your own key.
      </p>
      {state.error && (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          if (hasKey) void categorize();
          else
            onSetUpAi(() => {
              setKeySaved(true);
              void categorize();
            });
        }}
      >
        Categorize with AI
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setState({ name: 'hidden' });
        }}
      >
        Not now
      </button>
    </div>
  );
}
