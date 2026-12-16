import type { InstallHelp } from './install';

/**
 * Putting Monarchy on the Home Screen, at the top of Accounts until it's there. iOS has no
 * install prompt, so iPhones get Safari's steps; Chrome's own offer becomes an Install
 * button (https://web.dev/learn/pwa/installation-prompt). "Not now" hides it until Monarchy
 * is next opened.
 */
export function InstallCard({
  help,
  onInstall,
  onLater,
}: {
  help: InstallHelp;
  /** The browser's install dialog, for `prompt`. */
  onInstall: (() => void) | null;
  onLater: () => void;
}) {
  const later = (
    <button type="button" className="secondary" onClick={onLater}>
      Not now
    </button>
  );

  if (help === 'iphone') {
    return (
      <div className="card" role="region" aria-labelledby="install-title">
        <p>
          <strong id="install-title">Add Monarchy to your Home Screen</strong>
        </p>
        <p className="muted small">
          Safari may clear your data, and data in Safari stays in Safari. Add it before you import.
        </p>
        <ol className="steps" aria-label="Add to Home Screen">
          <li>
            <strong>Tap Share</strong>
            <span className="muted small">On newer iPhones, it’s in the ⋯ menu</span>
          </li>
          <li>
            <strong>Tap Add to Home Screen</strong>
            <span className="muted small">
              Scroll down if it’s not there. Leave Open as Web App on.
            </span>
          </li>
          <li>
            <strong>Open Monarchy from your Home Screen</strong>
          </li>
        </ol>
        {later}
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-labelledby="install-title">
      <p>
        <strong id="install-title">Install Monarchy</strong>
      </p>
      <p className="muted small">The browser may clear your data. Installed, it keeps it.</p>
      {help === 'prompt' && onInstall ? (
        <button type="button" onClick={onInstall}>
          Install
        </button>
      ) : (
        <ol className="steps" aria-label="Install">
          <li>
            <strong>Open the browser menu</strong>
            <span className="muted small">The ⋮ button, next to the address</span>
          </li>
          <li>
            <strong>Tap Install app or Add to Home screen</strong>
          </li>
        </ol>
      )}
      {later}
    </div>
  );
}
