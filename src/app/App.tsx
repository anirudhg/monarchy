import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useInstallPrompt } from '../pwa/installPrompt';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { PageBoundary } from './PageBoundary';
import {
  checkInFlow,
  CheckInStep,
  checkInTitle,
  PaycheckSetupStep,
  setupFlow,
  setupTitle,
  type CheckInFlow,
  type SetupFlow,
} from './PaycheckSetup';
import { PaycheckScreen, PaychecksScreen } from './Paychecks';
import { MigrationFailedError } from '../storage/db';
import { getSavedReports, getSettingsSummary, saveReport, setAiEnabled } from '../storage/settings';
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
import { DEFAULT_REPORT, openReports, ReportsScreen, type ReportView } from './ReportsScreen';
import { RulesScreen } from './RulesScreen';
import { TagsScreen } from './TagsScreen';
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
import {
  reportFilter,
  type Report,
  type SavedReport,
  type SavedReports,
} from '../domain/savedReports';
import { NO_FILTER } from '../domain/transactionFilter';
import { Loading } from './Loading';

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
  | { kind: 'tags' }
  | { kind: 'usage' }
  | { kind: 'paychecks' }
  | { kind: 'paycheck'; id: Id }
  // One step of setting up a paycheck, or of a check-in: a page each, sharing the flow's draft.
  // `then`: the paycheck's page opens in place of the steps once saved.
  | { kind: 'paycheckSetup'; flow: SetupFlow; step: number; then: 'paycheck' | null }
  | { kind: 'checkIn'; flow: CheckInFlow; step: number }
  // `then` runs once a key is saved.
  | { kind: 'aiSetup'; then: (() => void) | null }
  // `account`: opened from Accounts, so it can be edited and removed.
  | { kind: 'transactions'; view: TransactionView; account?: { id: Id; name: string } };

const PAGE_TITLE: Record<Page['kind'], string> = {
  import: 'Import',
  statements: 'Get statements',
  categories: 'Categories',
  rules: 'Rules',
  tags: 'Tags',
  usage: 'Usage',
  paychecks: 'Paychecks',
  paycheck: 'Paycheck',
  paycheckSetup: 'Set up paycheck',
  checkIn: 'Check in',
  aiSetup: 'Set up AI',
  transactions: 'Transactions',
};

/** A page's name, for the back link above the page on top of it. */
function pageTitle(page: Page): string {
  if (page.kind === 'paycheckSetup') return setupTitle(page.flow, page.step);
  if (page.kind === 'checkIn') return checkInTitle(page.step);
  return PAGE_TITLE[page.kind];
}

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

/** Each tab's page while storage opens, with the tab bar already in place. */
const START_LOADING: Record<Tab, ReactNode> = {
  accounts: <Loading shape="accounts" />,
  transactions: <Loading title="Transactions" shape="transactions" />,
  reports: <Loading title="Reports" shape="report" />,
  settings: <Loading title="Settings" shape="rows" />,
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
    return below ? pageTitle(below.page) : (TABS.find(([value]) => value === owner)?.[1] ?? '');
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
  // What each report opens with (decision 0031): read once the data is open. Reports waits for
  // it, so a report never resets under you when it arrives.
  const [savedReports, setSavedReports] = useState<SavedReports | null>(null);
  const readyDb = ready?.db;
  const householdId = ready?.household.id;
  useEffect(() => {
    if (!readyDb || householdId === undefined) return;
    let live = true;
    getSavedReports(readyDb, householdId)
      .then((saved) => {
        if (!live) return;
        setSavedReports(saved);
        setReportView(openReports(saved));
      })
      .catch((e: unknown) => {
        console.error(e);
        if (live) setSavedReports({});
      });
    return () => {
      live = false;
    };
  }, [readyDb, householdId]);
  const saveReportView = async (report: Report, one: SavedReport) => {
    if (!readyDb || householdId === undefined) return;
    await saveReport(readyDb, householdId, report, one);
    setSavedReports((before) => ({
      ...(before ?? {}),
      [report]: { ...one, filter: reportFilter(one.filter) },
    }));
  };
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

  // Setting up a paycheck from a deposit, or updating one, in the tab it was started in.
  const setUpPaycheck = (id: Id | null, deposit: Id | null, then: 'paycheck' | null = null) => {
    open({ kind: 'paycheckSetup', flow: setupFlow(id, deposit), step: 0, then });
  };
  // Closes every step of a flow, back to the page it started from, with `then` on top.
  const finishFlow = (owner: Tab, flow: object, then: Page | null) => {
    const stack = stacks[owner];
    const first = stack.findIndex((l) => 'flow' in l.page && l.page.flow === flow);
    const kept = first < 0 ? stack : stack.slice(0, first);
    if (owner === tab) pendingScroll.current = then ? 0 : (stack[first]?.returnY ?? 0);
    setPagesOf(owner, () => (then ? [...kept, { page: then, returnY: 0 }] : kept));
    reload();
  };
  // Goes back to an earlier step of a flow, closing the steps after it.
  const backToStep = (owner: Tab, flow: object, step: number) => {
    const stack = stacks[owner];
    const at = stack.findIndex(
      (l) => 'flow' in l.page && l.page.flow === flow && 'step' in l.page && l.page.step === step,
    );
    if (at < 0) return;
    if (owner === tab) pendingScroll.current = stack[at + 1]?.returnY ?? 0;
    setPagesOf(owner, () => stack.slice(0, at + 1));
  };
  // "Not now" on Cash flow's paycheck offer: until the app is reopened.
  const [paycheckLater, setPaycheckLater] = useState(false);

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
        {storage.status === 'loading' && START_LOADING[tab]}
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
                        onSetUpPaycheck={(deposit) => {
                          setUpPaycheck(null, deposit);
                        }}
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
                  {page.kind === 'tags' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <TagsScreen
                        db={storage.db}
                        household={storage.household}
                        onChanged={reload}
                      />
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
                          setUpPaycheck(null, null, 'paycheck');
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
                          setUpPaycheck(page.id, deposit);
                        }}
                        onCheckIn={(id) => {
                          open({ kind: 'checkIn', flow: checkInFlow(page.id, id), step: 0 });
                        }}
                        onDeleted={() => {
                          back(owner);
                          reload();
                        }}
                      />
                    </>
                  )}
                  {page.kind === 'paycheckSetup' && (
                    <>
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
                      <PaycheckSetupStep
                        db={storage.db}
                        household={storage.household}
                        flow={page.flow}
                        step={page.step}
                        dataVersion={dataVersion}
                        onNext={() => {
                          open({ ...page, step: page.step + 1 });
                        }}
                        onGoTo={(step) => {
                          backToStep(owner, page.flow, step);
                        }}
                        onSaved={(saved) => {
                          finishFlow(
                            owner,
                            page.flow,
                            page.then === 'paycheck' ? { kind: 'paycheck', id: saved.id } : null,
                          );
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
                      <CheckInStep
                        db={storage.db}
                        household={storage.household}
                        flow={page.flow}
                        step={page.step}
                        dataVersion={dataVersion}
                        onNext={() => {
                          open({ ...page, step: page.step + 1 });
                        }}
                        onSaved={() => {
                          finishFlow(owner, page.flow, null);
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
                      <BackButton
                        label={backLabel(owner, index)}
                        onBack={() => {
                          back(owner);
                        }}
                      />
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
                        onSetUpPaycheck={setUpPaycheck}
                        account={page.account}
                        titleAction={
                          page.account && (
                            <EditAccount
                              db={storage.db}
                              household={storage.household}
                              accountId={page.account.id}
                              onRenamed={reload}
                              onRemoved={() => {
                                back(owner);
                                reload();
                              }}
                            />
                          )
                        }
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
                onOpenAccount={(accountId, name) => {
                  open({
                    kind: 'transactions',
                    view: { ...DEFAULT_VIEW, filter: { ...NO_FILTER, accounts: [accountId] } },
                    account: { id: accountId, name },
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
                onSetUpPaycheck={setUpPaycheck}
              />
            )}
            {tab === 'reports' &&
              (savedReports ? (
                <ReportsScreen
                  db={storage.db}
                  household={storage.household}
                  dataVersion={dataVersion}
                  view={reportView}
                  onViewChange={setReportView}
                  saved={savedReports}
                  onSave={saveReportView}
                  onEdited={reload}
                  onSetUpPaycheck={setUpPaycheck}
                  onPaycheckNotNow={
                    paycheckLater
                      ? null
                      : () => {
                          setPaycheckLater(true);
                        }
                  }
                />
              ) : (
                <Loading title="Reports" shape="report" />
              ))}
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
                onTags={() => {
                  open({ kind: 'tags' });
                }}
                onPaychecks={() => {
                  open({ kind: 'paychecks' });
                }}
                onSetUpAi={(then) => {
                  openAiSetup(then);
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
      {storage.status !== 'error' && (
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
