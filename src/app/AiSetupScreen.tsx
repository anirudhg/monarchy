import { useState, type SyntheticEvent } from 'react';
import type { Household } from '../domain/model';
import { checkApiKey } from '../domain/settings';
import type { MonarchyDb } from '../storage/schema';
import { saveApiKey, SettingsError } from '../storage/settings';
import { consoleHref, isAppleMobile, type DeviceInfo } from './device';

export type KeyClipboard = Pick<Clipboard, 'readText' | 'writeText'>;

function ConsoleLink({
  path,
  label,
  inSafari,
}: {
  path: string;
  label: string;
  inSafari: boolean;
}) {
  const href = consoleHref(path, inSafari);
  // Safari is a separate app, so the link needs no new tab.
  return inSafari ? (
    <a className="button" href={href}>
      {label} ↗
    </a>
  ) : (
    <a className="button" href={href} target="_blank" rel="noreferrer">
      {label} ↗
    </a>
  );
}

/**
 * "Set up AI": getting a Claude API key, with every step on one page so it's still
 * in view when you come back from the Console. Its own page, so it can be opened
 * from Settings or after an import, and goes back there when done. The key is
 * never shown once saved (decision 0008).
 */
export function AiSetupScreen({
  db,
  household,
  backLabel,
  onClose,
  onSaved,
  clipboard = navigator.clipboard,
  device = navigator,
}: {
  db: MonarchyDb;
  household: Household;
  /** The page it goes back to, e.g. "Settings". */
  backLabel: string;
  /** Back, without a key. */
  onClose: () => void;
  /** A key was saved. */
  onSaved: () => void;
  clipboard?: KeyClipboard;
  device?: DeviceInfo;
}) {
  const inSafari = isAppleMobile(device);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(getKey: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      await saveApiKey(db, household.id, await getKey());
      onSaved();
    } catch (e) {
      setError(e instanceof SettingsError ? e.message : 'Couldn’t save. Try again.');
      setBusy(false);
    }
  }

  function pasteKey() {
    void save(async () => {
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
      return checked.key;
    });
  }

  function submitTyped(event: SyntheticEvent) {
    event.preventDefault();
    void save(() => Promise.resolve(typed));
  }

  return (
    <section aria-labelledby="setup-title">
      <button
        type="button"
        className="link-button back"
        aria-label={`Back to ${backLabel}`}
        onClick={onClose}
      >
        ‹ {backLabel}
      </button>
      <h1 id="setup-title">Set up AI</h1>
      <p className="muted small">
        Anthropic’s Haiku model can categorize new merchants for you. Monarchy sends it merchant
        names and categories, and nothing else. Most imports cost less than a cent.
      </p>

      <ol className="steps" aria-label="Get a key">
        <li>
          <strong>Buy $3 of credit</strong>
          <span className="muted small">
            This is the Claude Console, which has its own account. $3 covers hundreds of imports.
            Turn off auto-reload.
          </span>
          <ConsoleLink path="/settings/billing" label="Open Billing" inSafari={inSafari} />
        </li>
        <li>
          <strong>
            Set a $3 monthly limit <span className="tag">Optional</span>
          </strong>
          <span className="muted small">Make a workspace called Monarchy and give it a limit.</span>
          <ConsoleLink path="/settings/workspaces" label="Open Workspaces" inSafari={inSafari} />
          <ConsoleLink
            path="/spending/spend-limits"
            label="Open Spend limits"
            inSafari={inSafari}
          />
        </li>
        <li>
          <strong>Create a key and copy it</strong>
          <span className="muted small">
            Call it Monarchy, and put it in the Monarchy workspace if you made one. If you see a
            screen about identity federation, choose Continue with an API key.
          </span>
          <ConsoleLink path="/keys/api-keys" label="Open API keys" inSafari={inSafari} />
        </li>
        <li>
          <strong>Paste it here</strong>
          <span className="muted small">Your key stays on this phone.</span>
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
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
