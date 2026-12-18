import { useState, type SyntheticEvent } from 'react';
import type { Household } from '../domain/model';
import { checkApiKey, type AiProvider } from '../domain/settings';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary, saveApiKey, SettingsError } from '../storage/settings';
import { BackButton } from './BackButton';
import { isAppleMobile, type DeviceInfo } from './device';
import { Sheet } from './Sheet';
import { SiteLink } from './SiteLink';

export type KeyClipboard = Pick<Clipboard, 'readText' | 'writeText'>;

const PROVIDERS: readonly (readonly [AiProvider, string])[] = [
  ['anthropic', 'Claude'],
  ['openai', 'OpenAI'],
];

const NAME: Record<AiProvider, string> = { anthropic: 'Claude', openai: 'OpenAI' };

/** A checked key waiting for "Replace key", and the saved key it would replace. */
interface Replacing {
  key: string;
  provider: AiProvider;
  saved: string;
}

/**
 * "Set up AI": getting a Claude or OpenAI API key (decision 0034), with every step on one
 * page so it's still in view when you come back from the provider's site. Its own page, so it
 * can be opened from Settings or after an import, and goes back there when done. The key is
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
  const [provider, setProvider] = useState<AiProvider>('anthropic');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState<Replacing | null>(null);

  async function save(getKey: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      const key = await getKey();
      const checked = checkApiKey(key, provider);
      if (!checked.ok) throw new SettingsError(checked.message);
      // One key at a time (decision 0034): one already saved, e.g. in another tab, is replaced
      // only once you say so.
      const saved = await getSettingsSummary(db, household.id);
      if (saved.keyHint !== null) {
        setReplacing({
          key: checked.key,
          provider,
          saved: `${NAME[saved.provider ?? 'anthropic']} key ${saved.keyHint}`,
        });
        setBusy(false);
        return;
      }
      await saveApiKey(db, household.id, checked.key, provider);
      onSaved();
    } catch (e) {
      setError(e instanceof SettingsError ? e.message : 'Couldn’t save. Try again.');
      setBusy(false);
    }
  }

  async function replace(chosen: Replacing) {
    setBusy(true);
    setError(null);
    try {
      await saveApiKey(db, household.id, chosen.key, chosen.provider);
      setReplacing(null);
      onSaved();
    } catch (e) {
      setReplacing(null);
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
      const checked = checkApiKey(text, provider);
      if (!checked.ok) {
        const where = provider === 'openai' ? 'OpenAI' : 'the Console';
        throw new SettingsError(
          text.trim() ? checked.message : `Nothing copied yet. Copy the key in ${where} first.`,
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
      <BackButton label={backLabel} onBack={onClose} />
      <h1 id="setup-title">Set up AI</h1>
      <div className="segmented" role="group" aria-label="AI">
        {PROVIDERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={provider === value}
            onClick={() => {
              setProvider(value);
              setError(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {provider === 'openai' ? (
        <p className="muted small">
          OpenAI’s GPT-6 Luna model categorizes new merchants. It sees only merchant names and
          categories.
        </p>
      ) : (
        <p className="muted small">
          Anthropic’s Haiku model categorizes new merchants. It sees only merchant names and
          categories.
        </p>
      )}

      <ol className="steps" aria-label="Get a key">
        {provider === 'openai' ? (
          <>
            <li>
              <strong>Get credit</strong>
              <span className="muted small">
                ChatGPT Pro and Business include API credits: claim them in Billing. Or buy $5, and
                turn off auto-reload.
              </span>
              <SiteLink
                host="platform.openai.com"
                path="/settings/organization/billing/overview"
                label="Open Billing"
                inSafari={inSafari}
              />
            </li>
            <li>
              <strong>Create a key and copy it</strong>
              <span className="muted small">
                Call it Monarchy, and set a $3 monthly spend limit on it.
              </span>
              <SiteLink
                host="platform.openai.com"
                path="/api-keys"
                label="Open API keys"
                inSafari={inSafari}
              />
            </li>
          </>
        ) : (
          <>
            <li>
              <strong>Buy $3 of credit</strong>
              <span className="muted small">
                $3 covers hundreds of imports. Turn off auto-reload.
              </span>
              <SiteLink
                host="platform.claude.com"
                path="/settings/billing"
                label="Open Billing"
                inSafari={inSafari}
              />
            </li>
            <li>
              <strong>
                Set a $3 monthly limit <span className="tag">Optional</span>
              </strong>
              <span className="muted small">
                Make a workspace called Monarchy and give it a limit.
              </span>
              <SiteLink
                host="platform.claude.com"
                path="/settings/workspaces"
                label="Open Workspaces"
                inSafari={inSafari}
              />
              <SiteLink
                host="platform.claude.com"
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
              <SiteLink
                host="platform.claude.com"
                path="/keys/api-keys"
                label="Open API keys"
                inSafari={inSafari}
              />
            </li>
          </>
        )}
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
      {replacing && (
        <Sheet
          title={`Replace your ${replacing.saved} with this ${NAME[replacing.provider]} key?`}
          onClose={() => {
            setReplacing(null);
          }}
        >
          <button type="button" disabled={busy} onClick={() => void replace(replacing)}>
            Replace key
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setReplacing(null);
            }}
          >
            Keep it
          </button>
        </Sheet>
      )}
    </section>
  );
}
