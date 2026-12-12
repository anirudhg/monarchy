import { useState, type SyntheticEvent } from 'react';
import type { Household } from '../domain/model';
import { checkApiKey } from '../domain/settings';
import { USAGE_LABELS } from '../domain/usage';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, removeApiKey, saveApiKey, SettingsError } from '../storage/settings';
import { listUsage } from '../storage/usage';
import { useAsync } from './useAsync';

export type KeyClipboard = Pick<Clipboard, 'readText' | 'writeText'>;

const CONSOLE = 'platform.claude.com';

/**
 * A Console page, opened in the in-app browser (the only supported way from a
 * home-screen app) with a second link that asks iOS for Safari instead.
 * `x-safari-https:` is undocumented: it may do nothing from a home-screen app.
 */
function ConsoleLink({ path, label }: { path: string; label: string }) {
  return (
    <div className="console-link">
      <a className="button" href={`https://${CONSOLE}${path}`} target="_blank" rel="noreferrer">
        {label} ↗
      </a>
      <a className="small" href={`x-safari-https://${CONSOLE}${path}`}>
        Open in Safari
      </a>
    </div>
  );
}

/**
 * The Claude API key and on-device usage counts. Getting a key takes two trips to
 * the Claude Console, one thing each, with every step on this page so it's still
 * in view when you come back. Once saved, the key is only ever shown by its last
 * 4 characters (decision 0008).
 */
export function SettingsScreen({
  db,
  household,
  clipboard = navigator.clipboard,
}: {
  db: MonarchyDb;
  household: Household;
  clipboard?: KeyClipboard;
}) {
  const [version, setVersion] = useState(0);
  const [typed, setTyped] = useState('');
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

  function pasteKey() {
    void run(async () => {
      let text: string;
      try {
        text = await clipboard.readText();
      } catch {
        throw new SettingsError('Couldn’t read the clipboard. Use “Or type it” instead.');
      }
      const checked = checkApiKey(text);
      if (!checked.ok) {
        throw new SettingsError(
          text.trim() ? checked.message : 'Nothing copied yet. Copy the key in the Console first.',
        );
      }
      // Don't leave the key on the clipboard. Best effort: not every browser allows it.
      await clipboard.writeText('').catch(() => undefined);
      await saveApiKey(db, household.id, checked.key);
    });
  }

  function submitTyped(event: SyntheticEvent) {
    event.preventDefault();
    void run(async () => {
      await saveApiKey(db, household.id, typed);
      setTyped('');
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
          <h2 className="section-title">AI categories</h2>
          <p className="muted small">
            Claude suggests a category for each new merchant. Only merchant names and categories are
            sent, never amounts or dates. About 1¢ to $1 per import, paid to Anthropic.
          </p>

          {data.value.settings.keyHint === null ? (
            <ol className="steps" aria-label="Get a key">
              <li>
                <strong>Buy $5 of credit</strong>
                <span className="muted small">
                  Sign in or sign up (it’s separate from the Claude app). Leave auto-reload off, so
                  $5 is the most it can spend.
                </span>
                <ConsoleLink path="/settings/billing" label="Open Billing" />
              </li>
              <li>
                <strong>Create a key and copy it</strong>
                <span className="muted small">Name it Monarchy. It’s shown only once.</span>
                <ConsoleLink path="/keys/api-keys" label="Open API keys" />
              </li>
              <li>
                <strong>Paste it here</strong>
                <span className="muted small">Stored only on this phone.</span>
                <button type="button" disabled={busy} onClick={pasteKey}>
                  Paste key
                </button>
                <details>
                  <summary>Or type it</summary>
                  <form onSubmit={submitTyped}>
                    <label className="field">
                      <span className="muted small">Key</span>
                      <input
                        type="password"
                        value={typed}
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        onChange={(e) => {
                          setTyped(e.target.value);
                        }}
                      />
                    </label>
                    <button type="submit" className="secondary" disabled={busy}>
                      Save key
                    </button>
                  </form>
                </details>
              </li>
            </ol>
          ) : (
            <>
              <div className="key-row">
                <span>Claude key {data.value.settings.keyHint}</span>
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
              <p className="muted small">Suggestions arrive in the next update.</p>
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
