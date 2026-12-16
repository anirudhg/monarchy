import { useEffect, useState } from 'react';
import type { Household } from '../domain/model';
import { countAskable } from '../storage/ai';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, setAiEnabled } from '../storage/settings';
import { useAsync } from './useAsync';

/**
 * After an import. With AI on, it starts AI right away. Otherwise, after every import that
 * leaves anything AI hasn't tried, it offers to turn AI on (the user's choice, 2026-12-16): "Turn on" sets up a key first if there isn't one, then categorizes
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
      countAskable(db, household.id),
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
  if (count === 0 || settings.aiEnabled) return null;

  function answer(turnOn: boolean) {
    setAnswered(true);
    if (!turnOn) return;
    const begin = () => {
      void setAiEnabled(db, household.id, true).then(onStart);
    };
    if (settings.keyHint === null) onSetUpAi(begin);
    else begin();
  }

  return (
    <AiOfferCard
      count={count}
      onTurnOn={() => {
        answer(true);
      }}
      onNotNow={() => {
        answer(false);
      }}
    />
  );
}

/** The offer itself: on Import after an import, and at the top of Transactions. */
export function AiOfferCard({
  count,
  onTurnOn,
  onNotNow,
}: {
  count: number;
  onTurnOn: () => void;
  onNotNow: () => void;
}) {
  return (
    <div className="card">
      <p>
        <strong>
          Let AI categorize {count.toLocaleString()} uncategorized{' '}
          {count === 1 ? 'transaction' : 'transactions'}, and future imports?
        </strong>
      </p>
      <p className="muted small">
        Only merchant names and categories are sent to Claude, using your own key.
      </p>
      <button type="button" onClick={onTurnOn}>
        Turn on
      </button>
      <button type="button" className="secondary" onClick={onNotNow}>
        Not now
      </button>
    </div>
  );
}
