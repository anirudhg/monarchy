import { useEffect, useState } from 'react';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { MigrationFailedError } from '../storage/db';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';
import { AiSetupScreen } from './AiSetupScreen';
import { CategoriesScreen } from './CategoriesScreen';
import { HomeScreen } from './HomeScreen';
import { ImportScreen } from './ImportScreen';
import { SettingsScreen } from './SettingsScreen';
import { TabIcon } from './TabIcon';
import { TransactionsScreen } from './TransactionsScreen';
import { useStorage } from './useStorage';

const PERSISTENCE_LABEL: Record<PersistenceStatus, string> = {
  persisted: 'Storage: protected from eviction',
  'not-persisted': 'Storage: may be cleared by the browser. Add to Home Screen to protect it.',
  unsupported: 'Storage: protection not supported by this browser',
};

const TABS = [
  ['home', 'Home'],
  ['transactions', 'Transactions'],
  ['import', 'Import'],
  ['categories', 'Categories'],
  ['settings', 'Settings'],
] as const;

type Tab = (typeof TABS)[number][0];

export function App() {
  const storage = useStorage();
  const [persistence, setPersistence] = useState<PersistenceStatus | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  // "Set up AI" is its own page, opened over a tab and closed back to it.
  const [aiSetupOpen, setAiSetupOpen] = useState(false);
  // Bumped after data changes so screens reload.
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    void requestPersistentStorage().then(setPersistence);
  }, []);

  return (
    <div className="app">
      <UpdateBanner />
      <main>
        {storage.status === 'error' && storage.error instanceof MigrationFailedError && (
          <section role="alert">
            <h1>Couldn’t update your data</h1>
            <p>
              This version of Monarchy needed to update the data on this phone, and the update
              didn’t work. Your data is unchanged. Close Monarchy and open it again.
            </p>
            <p className="muted small">
              If this keeps happening, note this: v{__BUILD_INFO__.version} ·{' '}
              {__BUILD_INFO__.commit} · from data v{storage.error.fromVersion}
            </p>
          </section>
        )}
        {storage.status === 'error' && !(storage.error instanceof MigrationFailedError) && (
          <section role="alert">
            <h1>Can’t open storage</h1>
            <p>
              Monarchy keeps your data in this browser, and the browser didn’t allow it. Private
              Browsing can cause this. Nothing has been saved. Try opening Monarchy from your Home
              Screen.
            </p>
          </section>
        )}
        {storage.status === 'ready' && aiSetupOpen && (
          <AiSetupScreen
            db={storage.db}
            household={storage.household}
            backLabel={TABS.find(([value]) => value === tab)?.[1] ?? 'Settings'}
            onClose={() => {
              setAiSetupOpen(false);
            }}
          />
        )}
        {storage.status === 'ready' && !aiSetupOpen && (
          <>
            {tab === 'home' && (
              <HomeScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                onImport={() => {
                  setTab('import');
                }}
              />
            )}
            {tab === 'transactions' && (
              <TransactionsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
              />
            )}
            {tab === 'import' && (
              <ImportScreen
                db={storage.db}
                household={storage.household}
                onImported={() => {
                  setDataVersion((v) => v + 1);
                }}
                onDone={() => {
                  setTab('transactions');
                }}
              />
            )}
            {tab === 'categories' && (
              <CategoriesScreen db={storage.db} household={storage.household} />
            )}
            {tab === 'settings' && (
              <SettingsScreen
                db={storage.db}
                household={storage.household}
                onSetUpAi={() => {
                  setAiSetupOpen(true);
                }}
              />
            )}
          </>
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
          {TABS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-current={tab === value ? 'page' : undefined}
              onClick={() => {
                setTab(value);
                setAiSetupOpen(false);
              }}
            >
              <TabIcon name={value} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
