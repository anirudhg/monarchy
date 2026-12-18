import type { PersistenceStatus } from '../storage/persistence';
import { useState } from 'react';
import type { Household } from '../domain/model';
import type { MonarchyDb } from '../storage/schema';
import { countAskable } from '../storage/ai';
import {
  dismissCleanupRules,
  getSettingsSummary,
  removeApiKey,
  setAiEnabled,
} from '../storage/settings';
import { describeCriteria } from './ruleText';
import { useAsync } from './useAsync';
import { Sheet } from './Sheet';
import { Skeleton } from './Loading';

/**
 * Settings, as grouped rows like iOS Settings (docs/design-guide.md): Categories and Rules;
 * AI, with the Claude or OpenAI key (added on the "Set up AI" page, then only ever shown by its last 4
 * characters, decision 0008) and the switch that categorizes new imports; and Usage.
 */
/** Whether the browser may clear Monarchy's data. Home Screen apps are the ones protected. */
const STORAGE_LABEL: Record<PersistenceStatus, string> = {
  persisted: 'Protected',
  'not-persisted': 'May be cleared',
  unsupported: 'Not supported',
};

export function SettingsScreen({
  db,
  household,
  dataVersion,
  onCategories,
  onRules,
  onTags,
  onPaychecks,
  onSetUpAi,
  onStartAi,
  onUsage,
  persistence,
}: {
  db: MonarchyDb;
  household: Household;
  /** Bumped when data changes elsewhere, e.g. a key saved on "Set up AI". */
  dataVersion: number;
  /** Opens Categories as its own page. */
  onCategories: () => void;
  /** Opens Rules as its own page. */
  onRules: () => void;
  /** Opens Tags as its own page. */
  onTags: () => void;
  /** Opens Paychecks as its own page. */
  onPaychecks: () => void;
  /** Opens "Set up AI"; `then` runs once a key is saved there. */
  onSetUpAi: (then: () => void) => void;
  onStartAi: () => void;
  /** Opens Usage as its own page. */
  onUsage: () => void;
  /** Whether the browser keeps the data safe from clearing. Null until it answers. */
  persistence: PersistenceStatus | null;
}) {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Each control waits only for its own save, so tapping one never dims the other.
  const [removing, setRemoving] = useState(false);
  // "Remove your … key?" is open: a removed key can't be got back (the Console shows it once).
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [switching, setSwitching] = useState(false);
  // After turning AI on: how many uncategorized transactions AI could try now.
  const [askNow, setAskNow] = useState(0);
  // The switch moves as soon as it's tapped, not after the reload. Settings is the only
  // place that changes it while this screen is open.
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const data = useAsync(
    async () => {
      const settings = await getSettingsSummary(db, household.id);
      return { settings };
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
      setConfirmRemove(false);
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
    <section aria-labelledby="settings-title" aria-busy={data.status === 'loading' || undefined}>
      <h1 id="settings-title">Settings</h1>
      {data.status === 'error' && (
        <p role="alert">Couldn’t load settings. Try reopening the app.</p>
      )}
      {/* Headed groups, as iOS Settings has, so the rows don't run together. */}
      <section aria-labelledby="organize-title">
        <h2 id="organize-title" className="section-title">
          Organize
        </h2>
        <div className="group">
          <button type="button" className="nav-row" onClick={onCategories}>
            Categories
          </button>
          <button type="button" className="nav-row" onClick={onRules}>
            Rules
          </button>
          <button type="button" className="nav-row" onClick={onTags}>
            Tags
          </button>
        </div>
      </section>
      <section aria-labelledby="income-title">
        <h2 id="income-title" className="section-title">
          Income
        </h2>
        <div className="group">
          <button type="button" className="nav-row" onClick={onPaychecks}>
            Paychecks
          </button>
        </div>
      </section>
      {data.status === 'loading' && <Skeleton shape="rows" />}
      {data.status === 'ready' && (
        <>
          {(cleanup.updated.length > 0 || cleanup.check.length > 0) && (
            <section className="card" aria-labelledby="cleanup-rules-title">
              <h2 id="cleanup-rules-title" className="section-title">
                Cleaner merchant names
              </h2>
              {cleanup.updated.length > 0 && (
                <>
                  <p>These rules now use the new names:</p>
                  <ul>
                    {cleanup.updated.map((rule) => (
                      <li key={rule.id}>{describeCriteria(rule, household.currency)}</li>
                    ))}
                  </ul>
                </>
              )}
              {cleanup.check.length > 0 && (
                <>
                  <p>These rules match fewer transactions now. Check them in Rules:</p>
                  <ul>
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
          <section aria-labelledby="ai-title">
            <h2 id="ai-title" className="section-title">
              AI
            </h2>
            <div className="group">
              {data.value.settings.keyHint === null ? (
                <button
                  type="button"
                  className="nav-row"
                  onClick={() => {
                    // A new key turns AI on: offer what's uncategorized now, as the switch does.
                    onSetUpAi(() => {
                      void countAskable(db, household.id).then(setAskNow);
                    });
                  }}
                >
                  Set up AI
                </button>
              ) : (
                <>
                  <div className="value-row">
                    <span>
                      {data.value.settings.provider === 'openai' ? 'OpenAI' : 'Claude'} key{' '}
                      {data.value.settings.keyHint}
                    </span>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        setConfirmRemove(true);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  {confirmRemove && (
                    <Sheet
                      title={`Remove your ${data.value.settings.provider === 'openai' ? 'OpenAI' : 'Claude'} key?`}
                      onClose={() => {
                        setConfirmRemove(false);
                      }}
                    >
                      <p>AI stops categorizing new imports. Categories already set stay.</p>
                      <button type="button" disabled={removing} onClick={() => void removeKey()}>
                        Remove key
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setConfirmRemove(false);
                        }}
                      >
                        Keep it
                      </button>
                    </Sheet>
                  )}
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
                </>
              )}
            </div>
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
          </section>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="group">
            <button type="button" className="nav-row" onClick={onUsage}>
              Usage
            </button>
          </div>
          <section aria-labelledby="about-title">
            <h2 id="about-title" className="section-title">
              About
            </h2>
            <dl className="group">
              <div className="value-row">
                <dt>Storage</dt>
                <dd data-testid="persistence">{persistence && STORAGE_LABEL[persistence]}</dd>
              </div>
              <div className="value-row">
                <dt>Version</dt>
                <dd data-testid="version">
                  v{__BUILD_INFO__.version} · {__BUILD_INFO__.commit}
                </dd>
              </div>
            </dl>
          </section>
        </>
      )}
    </section>
  );
}
