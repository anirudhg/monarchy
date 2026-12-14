import { useState } from 'react';
import type { Household } from '../domain/model';
import { USAGE_LABELS } from '../domain/usage';
import type { MonarchyDb } from '../storage/schema';
import { countAskable } from '../storage/ai';
import {
  dismissCleanupRules,
  getSettingsSummary,
  removeApiKey,
  setAiEnabled,
} from '../storage/settings';
import { listUsage } from '../storage/usage';
import { formatMonth } from './format';
import { describeCriteria } from './ruleText';
import { useAsync } from './useAsync';

/**
 * Settings shows state, not setup: the Claude key (added on the "Set up AI" page,
 * then only ever shown by its last 4 characters, decision 0008), the switch that
 * categorizes new imports with AI, and on-device usage counts.
 */
export function SettingsScreen({
  db,
  household,
  dataVersion,
  onCategories,
  onSetUpAi,
  onStartAi,
}: {
  db: MonarchyDb;
  household: Household;
  /** Bumped when data changes elsewhere, e.g. a key saved on "Set up AI". */
  dataVersion: number;
  /** Opens Categories (with Rules) as its own page. */
  onCategories: () => void;
  onSetUpAi: () => void;
  onStartAi: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Each control waits only for its own save, so tapping one never dims the other.
  const [removing, setRemoving] = useState(false);
  const [switching, setSwitching] = useState(false);
  // After turning AI on: how many uncategorized transactions AI could try now.
  const [askNow, setAskNow] = useState(0);
  // The switch moves as soon as it's tapped, not after the reload. Settings is the only
  // place that changes it while this screen is open.
  const [aiOn, setAiOn] = useState<boolean | null>(null);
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
    setRemoving(true);
    setError(null);
    try {
      await removeApiKey(db, household.id);
      setAiOn(null);
      setVersion((v) => v + 1);
    } catch {
      setError('Couldn’t remove the key. Try again.');
    } finally {
      setRemoving(false);
    }
  }

  async function switchAi(on: boolean) {
    setSwitching(true);
    setError(null);
    setAskNow(0);
    setAiOn(on);
    try {
      await setAiEnabled(db, household.id, on);
      if (on) setAskNow(await countAskable(db, household.id));
      setVersion((v) => v + 1);
    } catch {
      setAiOn(null);
      setError('Couldn’t change that. Try again.');
    } finally {
      setSwitching(false);
    }
  }

  const cleanup =
    data.status === 'ready' ? data.value.settings.cleanupRules : { updated: [], check: [] };

  return (
    <section aria-labelledby="settings-title">
      <h1 id="settings-title">Settings</h1>
      {data.status === 'error' && (
        <p role="alert">Couldn’t load settings. Try reopening the app.</p>
      )}
      <button type="button" className="nav-row" onClick={onCategories}>
        Categories and rules
      </button>
      {data.status === 'ready' && (
        <>
          {(cleanup.updated.length > 0 || cleanup.check.length > 0) && (
            <section aria-labelledby="cleanup-rules-title">
              <h2 id="cleanup-rules-title" className="section-title">
                Cleaner merchant names
              </h2>
              {cleanup.updated.length > 0 && (
                <>
                  <p className="muted small">These rules now use the new names:</p>
                  <ul className="cleanup-rules">
                    {cleanup.updated.map((rule) => (
                      <li key={rule.id}>{describeCriteria(rule, household.currency)}</li>
                    ))}
                  </ul>
                </>
              )}
              {cleanup.check.length > 0 && (
                <>
                  <p className="muted small">
                    These rules match fewer transactions now. Check them in Categories and rules,
                    under Rules:
                  </p>
                  <ul className="cleanup-rules">
                    {cleanup.check.map((rule) => (
                      <li key={rule.id}>{describeCriteria(rule, household.currency)}</li>
                    ))}
                  </ul>
                </>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  dismissCleanupRules(db, household.id)
                    .then(() => {
                      setVersion((v) => v + 1);
                    })
                    .catch(() => {
                      setError('Couldn’t change that. Try again.');
                    });
                }}
              >
                OK
              </button>
            </section>
          )}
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
                  disabled={removing}
                  onClick={() => void removeKey()}
                >
                  Remove key
                </button>
              </div>
              <label className="switch-row">
                Categorize new imports with AI
                <input
                  type="checkbox"
                  role="switch"
                  checked={aiOn ?? data.value.settings.aiEnabled}
                  disabled={switching}
                  onChange={(event) => void switchAi(event.target.checked)}
                />
              </label>
              {askNow > 0 && (
                <div className="card">
                  <p>
                    Also categorize the {askNow.toLocaleString()} uncategorized transaction
                    {askNow === 1 ? '' : 's'} now?
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAskNow(0);
                      onStartAi();
                    }}
                  >
                    Categorize now
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setAskNow(0);
                    }}
                  >
                    Not now
                  </button>
                </div>
              )}
            </>
          )}
          {data.value.settings.aiLog.length > 0 && (
            <section aria-labelledby="ai-log-title">
              <h3 id="ai-log-title" className="ai-log-title">
                AI picks you changed
              </h3>
              <dl className="ai-log">
                {data.value.settings.aiLog.map((row) => (
                  <div key={row.month} className="usage-row">
                    <dt>{formatMonth(row.month)}</dt>
                    <dd>
                      {row.percent === null
                        ? row.changed.toLocaleString()
                        : `${row.changed.toLocaleString()} of ${row.categorized.toLocaleString()} (${String(row.percent)}%)`}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="muted small">This should go down as AI learns from your picks.</p>
            </section>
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
