import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useInstallPrompt } from '../pwa/installPrompt';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { PageBoundary } from './PageBoundary';
import { CheckInForm, PaycheckForm, VestForm } from './PaycheckForms';
import { PaycheckScreen, PaychecksScreen } from './Paychecks';
import { MigrationFailedError } from '../storage/db';
import { getSettingsSummary, setAiEnabled } from '../storage/settings';
import { requestPersistentStorage, type PersistenceStatus } from '../storage/persistence';
import { AiBanner } from './AiBanner';
import { EditAccount } from './AccountSheet';
import { AccountsScreen } from './AccountsScreen';
import { AiSetupScreen } from './AiSetupScreen';
import { BackButton } from './BackButton';
import { CategoriesScreen } from './CategoriesScreen';
import { isAppleMobile } from './device';
import { ImportScreen } from './ImportScreen';
import { InstallCard } from './InstallCard';
import { installHelp, isStandalone } from './install';
import { DEFAULT_REPORT, ReportsScreen, type ReportView } from './ReportsScreen';
import { RulesScreen } from './RulesScreen';
import { SettingsScreen } from './SettingsScreen';
import { StatementsGuide } from './StatementsGuide';
import { UsageScreen } from './UsageScreen';
import { TabIcon } from './TabIcon';
import { DEFAULT_VIEW, TransactionsScreen, type TransactionView } from './TransactionsScreen';
import { useAiJob } from './useAiJob';
import { useHistoryBack } from './useHistoryBack';
import { useSwipeBack } from './useSwipeBack';
import { useStorage } from './useStorage';
import type { Id } from '../domain/model';
import { NO_FILTER } from '../domain/transactionFilter';

const TABS = [
  ['accounts', 'Accounts'],
  ['transactions', 'Transactions'],
  ['reports', 'Reports'],
  ['settings', 'Settings'],
] as const;

type Tab = (typeof TABS)[number][0];

/**
 * A page opened in a tab, with a back link: Import from Accounts, Categories from Settings,
 * "Set up AI" from either, "Get statements" from Accounts or Import, a report's or an account's transactions, and a month opened from
 * Trends. Each tab keeps its own stack of pages, as iOS does. Every page stays mounted, hidden
 * when it's underneath another or in another tab, so it keeps its state: an import keeps going
 * while you look at another tab.
 */
type Page =
  | { kind: 'import' }
  | { kind: 'statements' }
  | { kind: 'categories' }
  | { kind: 'rules' }
  | { kind: 'usage' }
  | { kind: 'paychecks' }
  | { kind: 'paycheck'; id: Id }
  // A template, new (id null) or updated from a deposit (null: the newest).
  | { kind: 'paycheckEdit'; id: Id | null; deposit: Id | null }
  | { kind: 'vest'; template: Id; id: Id | null }
  | { kind: 'checkIn'; template: Id; id: Id | null }
  // `then` runs once a key is saved.
  | { kind: 'aiSetup'; then: (() => void) | null }
  // `account`: opened from Accounts, so it can be edited and removed.
  | { kind: 'transactions'; view: TransactionView; account?: Id };

const PAGE_TITLE: Record<Page['kind'], string> = {
  import: 'Import',
  statements: 'Get statements',
  categories: 'Categories',
  rules: 'Rules',
  usage: 'Usage',
  paychecks: 'Paychecks',
  paycheck: 'Paycheck',
  paycheckEdit: 'Paycheck',
  vest: 'Share vest',
  checkIn: 'Check-in',
  aiSetup: 'Set up AI',
  transactions: 'Transactions',
};

/** A page, and where the screen under it was scrolled to, for going back. */
interface Layer {
  page: Page;
  returnY: number;
}

const NO_PAGES: Record<Tab, readonly Layer[]> = {
  accounts: [],
  transactions: [],
  reports: [],
  settings: [],
};

export function App() {
  const storage = useStorage();
  const [persistence, setPersistence] = useState<PersistenceStatus | null>(null);
  const [tab, setTab] = useState<Tab>('accounts');
  const [stacks, setStacks] = useState(NO_PAGES);
  const pages = stacks[tab];
  const setPagesOf = (owner: Tab, change: (stack: readonly Layer[]) => readonly Layer[]) => {
    setStacks((all) => ({ ...all, [owner]: change(all[owner]) }));
  };
  const setPages = (change: (stack: readonly Layer[]) => readonly Layer[]) => {
    setPagesOf(tab, change);
  };
  // Where to scroll once the next screen is showing.
  const pendingScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    window.scrollTo(0, pendingScroll.current);
    pendingScroll.current = null;
  });
  const open = (page: Page) => {
    setPages((stack) => [...stack, { page, returnY: window.scrollY }]);
    pendingScroll.current = 0;
  };
  // Puts a page in place of the one showing, as "Import statements" on Get statements does.
  const replace = (page: Page) => {
    setPages((stack) => [...stack.slice(0, -1), { page, returnY: stack.at(-1)?.returnY ?? 0 }]);
    pendingScroll.current = 0;
  };
  // Closes the top page of a tab: the one showing, unless a page in another tab finished.
  const back = (owner: Tab = tab) => {
    if (owner === tab) pendingScroll.current = pages.at(-1)?.returnY ?? 0;
    setPagesOf(owner, (stack) => stack.slice(0, -1));
  };
  // Swipe right on a page to go back, with the screen underneath showing as it was left.
  const layers = useRef<(HTMLDivElement | null)[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const swipe = useSwipeBack(
    () => {
      back();
    },
    () => {
      const element = pages.length > 1 ? layers.current[pages.length - 2] : root.current;
      const top = pages.at(-1);
      return element && top ? { element, scrollY: top.returnY } : null;
    },
  );
  // Android's Back closes the top page too.
  useHistoryBack(
    pages.length,
    () => {
      back();
    },
    !isAppleMobile(navigator),
  );
  // Another tab shows where it was left; the tab you're on goes back to its top.
  const goToTab = (next: Tab) => {
    if (next === tab) setPages(() => []);
    setTab(next);
    pendingScroll.current = 0;
  };
  const openAiSetup = (then: (() => void) | null = null) => {
    open({ kind: 'aiSetup', then });
  };
  // The label of the back link on page `index` of a tab: whatever is underneath it.
  const backLabel = (owner: Tab, index: number): string => {
    const below = stacks[owner][index - 1];
    return below
      ? PAGE_TITLE[below.page.kind]
      : (TABS.find(([value]) => value === owner)?.[1] ?? '');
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
  // Turns AI on and runs it, opening "Set up AI" first if there's no key yet.
  const turnOnAi = () => {
    if (!ready) return;
    const begin = () => {
      void setAiEnabled(ready.db, ready.household.id, true).then(() => {
        reload();
        ai.start();
      });
    };
    void getSettingsSummary(ready.db, ready.household.id).then(({ keyHint }) => {
      if (keyHint === null) openAiSetup(begin);
      else begin();
    });
  };
  // "Not now" on the AI offer on Transactions: until the app is reopened.
  const [aiLater, setAiLater] = useState(false);
  const aiNotNow = aiLater
    ? null
    : () => {
        setAiLater(true);
      };
  // Runs AI once, opening "Set up AI" first if there's no key yet.
  const startAiOnce = () => {
    if (!ready) return;
    void getSettingsSummary(ready.db, ready.household.id).then(({ keyHint }) => {
      if (keyHint === null) openAiSetup(ai.start);
      else ai.start();
    });
  };

  // "Update template" on a paycheck's sheet: the form, in the tab it was tapped in.
  const updatePaycheck = (id: Id, deposit: Id) => {
    open({ kind: 'paycheckEdit', id, deposit });
  };

  useEffect(() => {
    void requestPersistentStorage().then(setPersistence);
  }, []);

  // Putting Monarchy on the Home Screen, until it's there or "Not now" for this visit.
  const promptInstall = useInstallPrompt();
  const [installLater, setInstallLater] = useState(false);
  const help = installLater
    ? null
    : installHelp({
        standalone: isStandalone(),
        device: navigator,
        canPrompt: promptInstall !== null,
      });

  return (
    <div className={ai.job.status === 'idle' ? 'app' : 'app with-banner'}>
      <UpdateBanner />
      <main>
        {storage.status === 'error' && storage.error instanceof MigrationFailedError && (
          <section role="alert">
            <h1>Couldn’t update your data</h1>
            <p>Your data is unchanged. Close Monarchy and open it again.</p>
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
              This browser won’t let Monarchy save data, as in Private Browsing. Open Monarchy from
              your Home Screen.
            </p>
          </section>
        )}
        {storage.status === 'ready' &&
          TABS.flatMap(([owner]) =>
            stacks[owner].map(({ page }, index) => (
              <div
                key={`${owner}:${String(index)}`}
                hidden={owner !== tab || index !== stacks[owner].length - 1}
                className="page-layer"
                ref={(element) => {
                  // Swiping back works on the tab showing.
                  if (owner !== tab) return;
                  layers.current[index] = element;
                  if (index === pages.length - 1) swipe.attach(element);
                }}
              >
                <PageBoundary
                  resetKey={dataVersion}
                  {...(index > 0 && {
                    back: {
                      label: backLabel(owner, index),
                      onBack: () => {
                        back(owner);
                      },
                    },
                  })}
                >
                  {page.kind === 'aiSetup' && (
                    <AiSetupScreen
                      db={storage.db}
                      household={storage.household}
                      backLabel={backLabel(owner, index)}
                      onClose={() => {
                        back(owner);
                      }}
                      onSaved={() => {
                        back(owner);
                        setDataVersion((v) => v + 1);
                        page.then?.();
                      }}
                    />
                  )}
                  {page.kind === 'statements' && (
                    <StatementsGuide
                      backLabel={backLabel(owner, index)}
                      onBack={() => {
                        back(owner);
                      }}
                      onImport={
                        stacks[owner][index - 1]?.page.kind === 'import'
                          ? null
                          : () => {
                              replace({ kind: 'import' });
                            }
                      }
                    />
                  )}
                  {page.kind === 'import' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <ImportScreen
                        db={storage.db}
                        household={storage.household}
                        onImported={reload}
                        onSetUpAi={openAiSetup}
                        onGuide={() => {
                          open({ kind: 'statements' });
                        }}
                        onStartAi={ai.start}
                        onDone={() => {
                          back(owner);
                          setTab('transactions');
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'categories' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <CategoriesScreen db={storage.db} household={storage.household} />
                    </>
                  )}
                  {page.kind === 'rules' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <RulesScreen db={storage.db} household={storage.household} />
                    </>
                  )}
                  {page.kind === 'paychecks' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <PaychecksScreen
                        db={storage.db}
                        household={storage.household}
                        dataVersion={dataVersion}
                        onAdd={() => {
                          open({ kind: 'paycheckEdit', id: null, deposit: null });
                        }}
                        onOpen={(id) => {
                          open({ kind: 'paycheck', id });
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'paycheck' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <PaycheckScreen
                        db={storage.db}
                        household={storage.household}
                        templateId={page.id}
                        dataVersion={dataVersion}
                        onUpdate={(deposit) => {
                          open({ kind: 'paycheckEdit', id: page.id, deposit });
                        }}
                        onVest={(id) => {
                          open({ kind: 'vest', template: page.id, id });
                        }}
                        onCheckIn={(id) => {
                          open({ kind: 'checkIn', template: page.id, id });
                        }}
                        onDeleted={() => {
                          back(owner);
                          reload();
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'paycheckEdit' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <PaycheckForm
                        db={storage.db}
                        household={storage.household}
                        templateId={page.id}
                        depositId={page.deposit}
                        dataVersion={dataVersion}
                        onSaved={(saved) => {
                          // A new template opens in place of the form.
                          if (page.id === null) replace({ kind: 'paycheck', id: saved.id });
                          else back(owner);
                          reload();
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'vest' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <VestForm
                        db={storage.db}
                        household={storage.household}
                        templateId={page.template}
                        vestId={page.id}
                        dataVersion={dataVersion}
                        onSaved={() => {
                          back(owner);
                          reload();
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'checkIn' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <CheckInForm
                        db={storage.db}
                        household={storage.household}
                        templateId={page.template}
                        checkInId={page.id}
                        dataVersion={dataVersion}
                        onSaved={() => {
                          back(owner);
                          reload();
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'usage' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <UsageScreen
                        db={storage.db}
                        household={storage.household}
                        dataVersion={dataVersion}
                      />
                    </>
                  )}
                  {page.kind === 'transactions' && (
                    <>
                      <div className="page-bar">
                        <BackButton
                          label={backLabel(owner, index)}
                          onBack={() => {
                            back(owner);
                          }}
                        />
                        {page.account && (
                          <EditAccount
                            db={storage.db}
                            household={storage.household}
                            accountId={page.account}
                            onRenamed={reload}
                            onRemoved={() => {
                              back(owner);
                              reload();
                            }}
                          />
                        )}
                      </div>
                      <TransactionsScreen
                        db={storage.db}
                        household={storage.household}
                        view={page.view}
                        onViewChange={(view) => {
                          setPagesOf(owner, (stack) =>
                            stack.map((layer, i) =>
                              i === index ? { ...layer, page: { ...page, view } } : layer,
                            ),
                          );
                        }}
                        dataVersion={dataVersion}
                        onStartAi={startAiOnce}
                        onTurnOnAi={turnOnAi}
                        onAiNotNow={aiNotNow}
                        onEdited={reload}
                        onUpdatePaycheck={updatePaycheck}
                      />
                    </>
                  )}
                </PageBoundary>
              </div>
            )),
          )}
        {storage.status === 'ready' && (
          <div hidden={pages.length > 0} ref={root}>
            {tab === 'accounts' && (
              <AccountsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                onImport={() => {
                  open({ kind: 'import' });
                }}
                onGuide={() => {
                  open({ kind: 'statements' });
                }}
                install={
                  help && (
                    <InstallCard
                      help={help}
                      onInstall={promptInstall}
                      onLater={() => {
                        setInstallLater(true);
                      }}
                    />
                  )
                }
                onOpenAccount={(accountId) => {
                  open({
                    kind: 'transactions',
                    view: { ...DEFAULT_VIEW, filter: { ...NO_FILTER, accounts: [accountId] } },
                    account: accountId,
                  });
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
                onTurnOnAi={turnOnAi}
                onAiNotNow={aiNotNow}
                onEdited={reload}
                onUpdatePaycheck={updatePaycheck}
              />
            )}
            {tab === 'reports' && (
              <ReportsScreen
                db={storage.db}
                household={storage.household}
                dataVersion={dataVersion}
                view={reportView}
                onViewChange={setReportView}
                onEdited={reload}
                onUpdatePaycheck={updatePaycheck}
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
                onRules={() => {
                  open({ kind: 'rules' });
                }}
                onPaychecks={() => {
                  open({ kind: 'paychecks' });
                }}
                onSetUpAi={() => {
                  openAiSetup();
                }}
                onStartAi={ai.start}
                onUsage={() => {
                  open({ kind: 'usage' });
                }}
                persistence={persistence}
              />
            )}
          </div>
        )}
      </main>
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
