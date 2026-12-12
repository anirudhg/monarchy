import { useState } from 'react';
import type { Household } from '../domain/model';
import { countUncategorized } from '../storage/ai';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary } from '../storage/settings';
import { useAsync } from './useAsync';

/**
 * After an import: offer to categorize what's still uncategorized with AI. With no key
 * yet, it opens "Set up AI" first and starts once a key is saved. The job itself runs
 * app-wide, with its progress and result in the banner above the tabs.
 */
export function AiOffer({
  db,
  household,
  onStart,
  onSetUpAi,
}: {
  db: MonarchyDb;
  household: Household;
  onStart: () => void;
  /** Opens "Set up AI"; `then` runs once a key is saved. */
  onSetUpAi: (then: () => void) => void;
}) {
  const [hidden, setHidden] = useState(false);
  const data = useAsync(async () => {
    const [count, settings] = await Promise.all([
      countUncategorized(db, household.id),
      getSettingsSummary(db, household.id),
    ]);
    return { count, hasKey: settings.keyHint !== null };
  }, [db, household.id]);

  if (hidden || data.status !== 'ready' || data.value.count === 0) return null;
  const { count, hasKey } = data.value;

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
      <button
        type="button"
        onClick={() => {
          const begin = () => {
            setHidden(true);
            onStart();
          };
          if (hasKey) begin();
          else onSetUpAi(begin);
        }}
      >
        Categorize with AI
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setHidden(true);
        }}
      >
        Not now
      </button>
    </div>
  );
}
