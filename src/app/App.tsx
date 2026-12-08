import { useEffect, useState } from 'react';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';

const PERSISTENCE_LABEL: Record<PersistenceStatus, string> = {
  persisted: 'Storage: protected from eviction',
  'not-persisted': 'Storage: may be cleared by the browser. Add to Home Screen to protect it.',
  unsupported: 'Storage: protection not supported by this browser',
};

export function App() {
  const [persistence, setPersistence] = useState<PersistenceStatus | null>(null);

  useEffect(() => {
    void requestPersistentStorage().then(setPersistence);
  }, []);

  return (
    <div className="app">
      <UpdateBanner />
      <main>
        <h1>Monarchy</h1>
        <p className="muted">Private, on-device personal finance tracker.</p>
        <p>Your data never leaves this device.</p>
      </main>
      <footer className="muted">
        {persistence && <p data-testid="persistence">{PERSISTENCE_LABEL[persistence]}</p>}
        <p data-testid="version">
          v{__BUILD_INFO__.version} · {__BUILD_INFO__.commit}
        </p>
      </footer>
    </div>
  );
}
