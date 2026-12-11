import { useState, type SyntheticEvent } from 'react';
import type { Household } from '../domain/model';
import { USAGE_LABELS } from '../domain/usage';
import type { MonarchyDb } from '../storage/schema';
import {
  getSettingsSummary,
  removeApiKey,
  saveApiKey,
  setAiEnabled,
  SettingsError,
} from '../storage/settings';
import { listUsage } from '../storage/usage';
import { useAsync } from './useAsync';

/**
 * AI on/off, the API key and on-device usage counts. The key never reaches this
 * screen once saved: only its last 4 characters (decision 0008).
 */
export function SettingsScreen({ db, household }: { db: MonarchyDb; household: Household }) {
  const [version, setVersion] = useState(0);
  const [keyInput, setKeyInput] = useState('');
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
    [db, household.id, version],
    { keepPrevious: true },
  );

  async function run(change: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await change();
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof SettingsError ? e.message : 'Couldn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function submitKey(event: SyntheticEvent) {
    event.preventDefault();
    void run(async () => {
      await saveApiKey(db, household.id, keyInput);
      setKeyInput('');
    });
  }

  return (
    <section aria-labelledby="settings-title">
      <h1 id="settings-title">Settings</h1>
      {data.status === 'error' && (
        <p role="alert">Couldn’t load settings. Try reopening the app.</p>
      )}
      {data.status === 'ready' && (
        <>
          <h2 className="section-title">AI filing</h2>
          <p className="muted small">
            Off unless you turn it on. Only what the README’s “What AI sees” lists is sent, using
            your own Anthropic API key.
          </p>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={data.value.settings.aiEnabled}
              disabled={busy || data.value.settings.keyHint === null}
              onChange={(e) => {
                const on = e.target.checked;
                void run(() => setAiEnabled(db, household.id, on));
              }}
            />
            <span>File with AI</span>
          </label>

          {data.value.settings.keyHint === null ? (
            <form onSubmit={submitKey}>
              <label className="field">
                <span className="muted small">API key</span>
                <input
                  type="password"
                  value={keyInput}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                  }}
                />
              </label>
              <p className="muted small">
                Stored only on this phone. Use a key just for Monarchy, with a low monthly limit.
              </p>
              <button type="submit" disabled={busy}>
                Save key
              </button>
            </form>
          ) : (
            <div className="key-row">
              <span>Key ending {data.value.settings.keyHint}</span>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  void run(() => removeApiKey(db, household.id));
                }}
              >
                Remove key
              </button>
            </div>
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
