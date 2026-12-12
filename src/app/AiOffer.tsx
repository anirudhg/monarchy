import { useEffect, useState } from 'react';
import type { Household } from '../domain/model';
import { countUncategorized } from '../storage/ai';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, markAiOffered, setAiEnabled } from '../storage/settings';
import { useAsync } from './useAsync';

/**
 * After an import. With AI on, it starts AI right away. Otherwise, the first time only, it
 * offers to turn AI on: "Turn on" sets up a key first if there isn't one, then categorizes
 * these and every later import. The job itself runs app-wide, shown in the banner above
 * the tabs.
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
  const [answered, setAnswered] = useState(false);
  const data = useAsync(async () => {
    const [count, settings] = await Promise.all([
      countUncategorized(db, household.id),
      getSettingsSummary(db, household.id),
    ]);
    return { count, settings };
  }, [db, household.id]);

  const autoStart =
    data.status === 'ready' &&
    data.value.count > 0 &&
    data.value.settings.aiEnabled &&
    data.value.settings.keyHint !== null;
  useEffect(() => {
    if (autoStart) onStart();
  }, [autoStart, onStart]);

  if (answered || data.status !== 'ready') return null;
  const { count, settings } = data.value;
  if (count === 0 || settings.aiOffered || settings.aiEnabled) return null;

  function answer(turnOn: boolean) {
    setAnswered(true);
    void markAiOffered(db, household.id);
    if (!turnOn) return;
    const begin = () => {
      void setAiEnabled(db, household.id, true).then(onStart);
    };
    if (settings.keyHint === null) onSetUpAi(begin);
    else begin();
  }

  return (
    <div className="card">
      <p>
        <strong>Let AI categorize these {count.toLocaleString()}, and future imports?</strong>
      </p>
      <p className="muted small">
        Only merchant names and categories are sent to Claude, using your own key.
      </p>
      <button
        type="button"
        onClick={() => {
          answer(true);
        }}
      >
        Turn on
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          answer(false);
        }}
      >
        Not now
      </button>
    </div>
  );
}
