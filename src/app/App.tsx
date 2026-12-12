import { useCallback, useEffect, useState } from 'react';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { MigrationFailedError } from '../storage/db';
import { getSettingsSummary } from '../storage/settings';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';
import { AiBanner } from './AiBanner';
import { AccountsScreen } from './AccountsScreen';
import { AiSetupScreen } from './AiSetupScreen';
import { BackButton } from './BackButton';
import { CategoriesScreen } from './CategoriesScreen';
import { ImportScreen } from './ImportScreen';
import { DEFAULT_REPORT, ReportsScreen, type ReportView } from './ReportsScreen';
import { SettingsScreen } from './SettingsScreen';
import { TabIcon } from './TabIcon';
import { DEFAULT_VIEW, TransactionsScreen, type TransactionView } from './TransactionsScreen';
import { useAiJob } from './useAiJob';
import { useStorage } from './useStorage';
import { NO_FILTER } from '../domain/transactionFilter';

const PERSISTENCE_LABEL: Record<PersistenceStatus, string> = {
  persisted: 'Storage: protected from eviction',
  'not-persisted': 'Storage: may be cleared by the browser. Add to Home Screen to protect it.',
  unsupported: 'Storage: protection not supported by this browser',
};

const TABS = [
  ['accounts', 'Accounts'],
  ['transactions', 'Transactions'],
  ['reports', 'Reports'],
  ['settings', 'Settings'],
] as const;

type Tab = (typeof TABS)[number][0];

/**
 * A page opened over a tab, with a back link: Import from Accounts, Categories from Settings,
 * "Set up AI" from either. They stack, and the ones underneath stay mounted, keeping their state.
 */
type Page =
  | { kind: 'import' }
  | { kind: 'categories' }
  // `then` runs once a key is saved.
  | { kind: 'aiSetup'; then: (() => void) | null };

const PAGE_TITLE: Record<Page['kind'], string> = {
  import: 'Import',
  categories: 'Categories',
  aiSetup: 'Set up AI',
};

export function App() {
  const storage = useStorage();
  const [persistence, setPersistence] = useState<PersistenceStatus | null>(null);
  const [tab, setTab] = useState<Tab>('accounts');
  const [pages, setPages] = useState<readonly Page[]>([]);
  const open = (page: Page) => {
    setPages((stack) => [...stack, page]);
  };
  const back = () => {
    setPages((stack) => stack.slice(0, -1));
  };
  const goToTab = (next: Tab) => {
    setTab(next);
    setPages([]);
  };
  const openAiSetup = (then: (() => void) | null = null) => {
    open({ kind: 'aiSetup', then });
  };
  // The label of the back link on page `index`: whatever is underneath it.
  const backLabel = (index: number): string => {
    const below = pages[index - 1];
    return below ? PAGE_TITLE[below.kind] : (TABS.find(([value]) => value === tab)?.[1] ?? '');
  };
  // The Transactions filter and sort, kept across tabs while the app is open.
  const [transactionView, setTransactionView] = useState<TransactionView>(DEFAULT_VIEW);
  const [reportView, setReportView] = useState<ReportView>(DEFAULT_REPORT);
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
        {storage.status === 'ready' &&
          pages.map((page, index) => (
            <div key={index} hidden={index !== pages.length - 1}>
              {page.kind === 'aiSetup' && (
                <AiSetupScreen
                  db={storage.db}
                  household={storage.household}
                  backLabel={backLabel(index)}
                  onClose={back}
                  onSaved={() => {
                    back();
                    setDataVersion((v) => v + 1);
                    page.then?.();
                  }}
                />
              )}
              {page.kind === 'import' && (
                <>
                  <BackButton label={backLabel(index)} onBack={back} />
                  <ImportScreen
                    db={storage.db}
                    household={storage.household}
                    onImported={reload}
                    onSetUpAi={openAiSetup}
                    onStartAi={ai.start}
                    onDone={() => {
                      goToTab('transactions');
                    }}
                  />
                </>
              )}
              {page.kind === 'categories' && (
                <>
                  <BackButton label={backLabel(index)} onBack={back} />
                  <CategoriesScreen db={storage.db} household={storage.household} />
                </>
              )}
            </div>
          ))}
        {storage.status === 'ready' && (
          <div hidden={pages.length > 0}>
            {tab === 'accounts' && (
              <AccountsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                onImport={() => {
                  open({ kind: 'import' });
                }}
                onOpenAccount={(accountId) => {
                  setTransactionView({
                    ...transactionView,
                    filter: { ...NO_FILTER, accounts: [accountId] },
                  });
                  goToTab('transactions');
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
            {tab === 'reports' && (
              <ReportsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                view={reportView}
                onViewChange={setReportView}
                onShowTransactions={(filter) => {
                  setTransactionView({ ...transactionView, filter });
                  goToTab('transactions');
                }}
              />
            )}
            {tab === 'settings' && (
              <SettingsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                onCategories={() => {
                  open({ kind: 'categories' });
                }}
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
              goToTab('transactions');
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
                  goToTab(value);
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
