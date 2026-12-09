import { useEffect, useState } from 'react';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';
import { CategoriesScreen } from './CategoriesScreen';
import { useStorage } from './useStorage';

const PERSISTENCE_LABEL: Record<PersistenceStatus, string> = {
  persisted: 'Storage: protected from eviction',
  'not-persisted': 'Storage: may be cleared by the browser. Add to Home Screen to protect it.',
  unsupported: 'Storage: protection not supported by this browser',
};

type Tab = 'home' | 'categories';

export function App() {
  const storage = useStorage();
  const [persistence, setPersistence] = useState<PersistenceStatus | null>(null);
  const [tab, setTab] = useState<Tab>('home');

  useEffect(() => {
    void requestPersistentStorage().then(setPersistence);
  }, []);

  return (
    <div className="app">
      <UpdateBanner />
      <main>
        {storage.status === 'error' && (
          <section role="alert">
            <h1>Can’t open storage</h1>
            <p>
              Monarchy keeps your data in this browser, and the browser didn’t allow it. Private
              Browsing can cause this. Nothing has been saved. Try opening Monarchy from your Home
              Screen.
            </p>
          </section>
        )}
        {storage.status === 'ready' && tab === 'home' && (
          <section>
            <h1>Monarchy</h1>
            <p className="muted">Private, on-device personal finance tracker.</p>
            <p>No statements yet. CSV import is coming next.</p>
          </section>
        )}
        {storage.status === 'ready' && tab === 'categories' && (
          <CategoriesScreen db={storage.db} household={storage.household} />
        )}
      </main>
      <footer className="muted">
        {persistence && <p data-testid="persistence">{PERSISTENCE_LABEL[persistence]}</p>}
        <p data-testid="version">
          v{__BUILD_INFO__.version} · {__BUILD_INFO__.commit}
        </p>
      </footer>
      {storage.status === 'ready' && (
        <nav className="tabs" aria-label="Sections">
          <TabButton current={tab} value="home" onSelect={setTab}>
            Home
          </TabButton>
          <TabButton current={tab} value="categories" onSelect={setTab}>
            Categories
          </TabButton>
        </nav>
      )}
    </div>
  );
}

function TabButton({
  current,
  value,
  onSelect,
  children,
}: {
  current: Tab;
  value: Tab;
  onSelect: (tab: Tab) => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-current={current === value ? 'page' : undefined}
      onClick={() => {
        onSelect(value);
      }}
    >
      {children}
    </button>
  );
}
