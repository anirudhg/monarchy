import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { fetchPendingVersion, type PendingVersion } from './pendingVersion';

/**
 * Tap-to-update. A new version is downloaded in the background but only
 * activated when the user taps "Update". See docs/decisions/0004-tap-to-update.md.
 */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      // Look for updates whenever the app comes back to the foreground.
      // This only downloads; activation still requires a tap.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update();
      });
    },
  });

  return needRefresh ? <UpdatePrompt onUpdate={() => void updateServiceWorker(true)} /> : null;
}

export function UpdatePrompt({ onUpdate }: { onUpdate: () => void }) {
  const [pending, setPending] = useState<PendingVersion | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchPendingVersion(import.meta.env.BASE_URL).then((info) => {
      if (!cancelled) setPending(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="update-banner" role="status">
      <div>
        <strong>Update available</strong>
        {pending && (
          <p className="muted">
            v{pending.version} ({pending.commit}): {pending.message}
          </p>
        )}
      </div>
      <button type="button" onClick={onUpdate}>
        Update
      </button>
    </div>
  );
}
