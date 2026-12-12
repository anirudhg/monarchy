import { useState } from 'react';
import type { Household } from '../domain/model';
import { USAGE_LABELS } from '../domain/usage';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, removeApiKey } from '../storage/settings';
import { listUsage } from '../storage/usage';
import { useAsync } from './useAsync';

/**
 * Settings shows state, not setup: the Claude key (added on the "Set up AI" page,
 * then only ever shown by its last 4 characters, decision 0008) and on-device
 * usage counts.
 */
export function SettingsScreen({
  db,
  household,
  dataVersion,
  onSetUpAi,
}: {
  db: MonarchyDb;
  household: Household;
  /** Bumped when data changes elsewhere, e.g. a key saved on "Set up AI". */
  dataVersion: number;
  onSetUpAi: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const data = useAsync(
    async () => {
      const [settings, usage] = await Promise.all([
        getSettingsSummary(db, household.id),
        listUsage(db, household.id),
      ]);
      return { settings, usage };
    },
    [db, household.id, version, dataVersion],
    { keepPrevious: true },
  );

  async function removeKey() {
    setBusy(true);
    setError(null);
    try {
      await removeApiKey(db, household.id);
      setVersion((v) => v + 1);
    } catch {
      setError('Couldn’t remove the key. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="settings-title">
      <h1 id="settings-title">Settings</h1>
      {data.status === 'error' && (
        <p role="alert">Couldn’t load settings. Try reopening the app.</p>
      )}
      {data.status === 'ready' && (
        <>
          <h2 className="section-title">AI categories</h2>
          {data.value.settings.keyHint === null ? (
            <>
              <p className="muted small">Claude suggests a category for each new merchant.</p>
              <button type="button" onClick={onSetUpAi}>
                Set up AI
              </button>
            </>
          ) : (
            <>
              <div className="key-row">
                <span>Claude key {data.value.settings.keyHint}</span>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void removeKey()}
                >
                  Remove key
                </button>
              </div>
              <p className="muted small">After each import, you’re offered AI categorizing.</p>
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <details className="usage">
            <summary>Usage counts</summary>
            <p className="muted small">
              Counted on this phone only and never sent anywhere. They show which rule options get
              used.
            </p>
            <dl>
              {USAGE_LABELS.map(([event, label]) => (
                <div key={event} className="usage-row">
                  <dt>{label}</dt>
                  <dd>{data.value.usage[event] ?? 0}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
