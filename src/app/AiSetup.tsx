import { useState, type SyntheticEvent } from 'react';
import { AI_SETUP_STEPS } from '../domain/aiSetup';
import { checkApiKey } from '../domain/settings';
import { SettingsError } from '../storage/settings';

export type KeyClipboard = Pick<Clipboard, 'readText' | 'writeText'>;

interface Props {
  step: number;
  busy: boolean;
  error: string | null;
  /** Runs a change and reloads Settings; shows a SettingsError's message. */
  run: (change: () => Promise<void>) => Promise<void>;
  goTo: (step: number | null) => Promise<void>;
  saveKey: (key: string) => Promise<void>;
  clipboard: KeyClipboard;
}

/**
 * "Set up AI": one step per screen, each linking to the right Claude Console page.
 * The step is saved, so coming back from Safari reopens it here.
 */
export function AiSetup({ step, busy, error, run, goTo, saveKey, clipboard }: Props) {
  const [typed, setTyped] = useState('');
  const current = AI_SETUP_STEPS[step];
  if (!current) return null;
  const last = step === AI_SETUP_STEPS.length - 1;

  function pasteKey() {
    void run(async () => {
      let text: string;
      try {
        text = await clipboard.readText();
      } catch {
        throw new SettingsError('Couldn’t read the clipboard. Paste the key in the box below.');
      }
      const checked = checkApiKey(text);
      if (!checked.ok) {
        throw new SettingsError(
          text.trim() ? checked.message : 'Nothing copied yet. Copy the key in the Console first.',
        );
      }
      // Don't leave the key on the clipboard. Best effort: not every browser allows it.
      await clipboard.writeText('').catch(() => undefined);
      await saveKey(checked.key);
    });
  }

  function submitTyped(event: SyntheticEvent) {
    event.preventDefault();
    void run(async () => {
      await saveKey(typed);
      setTyped('');
    });
  }

  return (
    <section aria-labelledby="setup-title" className="setup">
      <h1 id="setup-title">Set up AI</h1>
      <p className="muted small">
        Step {step + 1} of {AI_SETUP_STEPS.length}
      </p>
      <h2 className="section-title">{current.title}</h2>
      {current.body.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {current.links.map((link) => (
        <a key={link.url} className="button" href={link.url} target="_blank" rel="noreferrer">
          {link.label} ↗
        </a>
      ))}
      {last && (
        <>
          <button type="button" disabled={busy} onClick={pasteKey}>
            Paste key
          </button>
          <form onSubmit={submitTyped}>
            <label className="field">
              <span className="muted small">Or type it here</span>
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
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="setup-nav">
        {step > 0 ? (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void goTo(step - 1)}
          >
            Back
          </button>
        ) : (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void goTo(null)}
          >
            Not now
          </button>
        )}
        {!last && (
          <button type="button" disabled={busy} onClick={() => void goTo(step + 1)}>
            Next
          </button>
        )}
      </div>
      {step > 0 && (
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => void goTo(null)}
        >
          Stop setting up
        </button>
      )}
    </section>
  );
}
