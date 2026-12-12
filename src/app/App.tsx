import { useCallback, useEffect, useState } from 'react';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { MigrationFailedError } from '../storage/db';
import { getSettingsSummary } from '../storage/settings';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';
import { AiBanner } from './AiBanner';
import { AiSetupScreen } from './AiSetupScreen';
import { CategoriesScreen } from './CategoriesScreen';
import { HomeScreen } from './HomeScreen';
import { ImportScreen } from './ImportScreen';
import { SettingsScreen } from './SettingsScreen';
import { TabIcon } from './TabIcon';
import { DEFAULT_VIEW, TransactionsScreen, type TransactionView } from './TransactionsScreen';
import { useAiJob } from './useAiJob';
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
  // "Set up AI" is its own page, opened over a tab (which stays mounted, keeping its
  // state) and closed back to it. `then` runs once a key is saved.
  const [aiSetup, setAiSetup] = useState<{ then: (() => void) | null } | null>(null);
  const openAiSetup = (then: (() => void) | null = null) => {
    setAiSetup({ then });
  };
  // The Transactions filter and sort, kept across tabs while the app is open.
  const [transactionView, setTransactionView] = useState<TransactionView>(DEFAULT_VIEW);
  // Bumped after data changes so screens reload.
  const [dataVersion, setDataVersion] = useState(0);
  const ready = storage.status === 'ready' ? storage : null;
  const reload = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);
  const ai = useAiJob(ready, reload);
  // Runs AI once, opening "Set up AI" first if there's no key yet.
  const startAiOnce = () => {
    if (!ready) return;
    void getSettingsSummary(ready.db, ready.household.id).then(({ keyHint }) => {
      if (keyHint === null) openAiSetup(ai.start);
      else ai.start();
    });
  };

  useEffect(() => {
    void requestPersistentStorage().then(setPersistence);
  }, []);

  return (
    <div className={ai.job.status === 'idle' ? 'app' : 'app with-banner'}>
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
        {storage.status === 'ready' && aiSetup && (
          <AiSetupScreen
            db={storage.db}
            household={storage.household}
            backLabel={TABS.find(([value]) => value === tab)?.[1] ?? 'Settings'}
            onClose={() => {
              setAiSetup(null);
            }}
            onSaved={() => {
              setAiSetup(null);
              setDataVersion((v) => v + 1);
              aiSetup.then?.();
            }}
          />
        )}
        {storage.status === 'ready' && (
          <div hidden={aiSetup !== null}>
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
                view={transactionView}
                onViewChange={setTransactionView}
                dataVersion={dataVersion}
                onStartAi={startAiOnce}
              />
            )}
            {tab === 'import' && (
              <ImportScreen
                db={storage.db}
                household={storage.household}
                onImported={() => {
                  setDataVersion((v) => v + 1);
                }}
                onSetUpAi={openAiSetup}
                onStartAi={ai.start}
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
                dataVersion={dataVersion}
                onSetUpAi={() => {
                  openAiSetup();
                }}
                onStartAi={ai.start}
              />
            )}
          </div>
        )}
      </main>
      <footer className="muted">
        {persistence && <p data-testid="persistence">{PERSISTENCE_LABEL[persistence]}</p>}
        <p data-testid="version">
          v{__BUILD_INFO__.version} · {__BUILD_INFO__.commit}
        </p>
      </footer>
      {storage.status === 'ready' && (
        <div className="bottom-bar">
          <AiBanner
            job={ai.job}
            onSee={() => {
              setTab('transactions');
              setAiSetup(null);
              ai.dismiss();
            }}
            onRetry={ai.start}
            onDismiss={ai.dismiss}
          />
          <nav className="tabs" aria-label="Sections">
            {TABS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-current={tab === value ? 'page' : undefined}
                onClick={() => {
                  setTab(value);
                  setAiSetup(null);
                }}
              >
                <TabIcon name={value} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
      )}
    </div>
  );
}
