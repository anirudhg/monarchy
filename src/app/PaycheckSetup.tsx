import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { merchantKey } from '../domain/merchantKey';
import type { Household, Id, IsoDate, Transaction } from '../domain/model';
import { formatMoney, minor, negate, type Minor } from '../domain/money';
import {
  amountsOf,
  checkInChanges,
  DEDUCTIONS,
  DEDUCTION_NAME,
  noParts,
  setupDeposits,
  TOTALS,
  templateOf,
  versionFor,
  type CheckIn,
  type Parts,
  type PaycheckTemplate,
  type PayVersion,
  type Total,
} from '../domain/paychecks';
import { listCategoryTree } from '../storage/households';
import {
  deleteCheckIn,
  listPaychecks,
  PaycheckChangeError,
  saveCheckIn,
  savePaycheck,
} from '../storage/paychecks';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { formatDate, todayIso } from './format';
import { AmountField } from './AmountField';
import { toError, useAsync } from './useAsync';
import { Skeleton } from './Loading';

/**
 * Setting up a paycheck, and checking in on it, one question per page (decision 0029), as
 * GOV.UK's question pages do: each step is its own page, so back and swipe back go a step
 * back. The pages of one flow share a draft.
 */

/** What the pages of one flow have typed so far. */
export class Draft<T> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = (): T => this.value;
  set = (change: Partial<T>): void => {
    this.value = { ...this.value, ...change };
    for (const listener of this.listeners) listener();
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

function useDraft<T>(draft: Draft<T>): T {
  return useSyncExternalStore(draft.subscribe, draft.get);
}

const copyParts = (parts: Parts): Parts => ({
  taxes: [...parts.taxes],
  retirement: [...parts.retirement],
  healthSavings: [...parts.healthSavings],
  espp: [...parts.espp],
});

// ---------------------------------------------------------------------------------------------
// Set-up

export const SETUP_STEPS = [
  'start',
  'deposit',
  'gross',
  'taxes',
  'retirement',
  'healthSavings',
  'espp',
  'review',
] as const;

interface SetupDraft {
  started: boolean;
  depositId: Id | null;
  name: string;
  gross: Minor | null;
  parts: Parts;
}

export interface SetupFlow {
  kind: 'setup';
  /** Null for a new paycheck. */
  templateId: Id | null;
  /** The deposit to start from; null for the newest. */
  depositId: Id | null;
  draft: Draft<SetupDraft>;
}

export function setupFlow(templateId: Id | null, depositId: Id | null): SetupFlow {
  return {
    kind: 'setup',
    templateId,
    depositId,
    draft: new Draft<SetupDraft>({
      started: false,
      depositId: null,
      name: '',
      gross: null,
      parts: noParts(),
    }),
  };
}

const SETUP_TITLE: Record<(typeof SETUP_STEPS)[number], string> = {
  start: 'Set up paycheck',
  deposit: 'Your paycheck',
  gross: 'Gross pay',
  taxes: DEDUCTION_NAME.taxes,
  retirement: DEDUCTION_NAME.retirement,
  healthSavings: DEDUCTION_NAME.healthSavings,
  espp: DEDUCTION_NAME.espp,
  review: 'Review',
};

export function setupTitle(flow: SetupFlow, step: number): string {
  const name = SETUP_STEPS[step] ?? 'review';
  return name === 'start' && flow.templateId ? 'Update paycheck' : SETUP_TITLE[name];
}

interface Loaded {
  templates: PaycheckTemplate[];
  transactions: Transaction[];
  paychecksId: Id | null;
}

function usePaycheckData(db: MonarchyDb, householdId: Id, dataVersion: number) {
  return useAsync<Loaded>(async () => {
    const [templates, transactions, tree] = await Promise.all([
      listPaychecks(db, householdId),
      listTransactions(db, householdId),
      listCategoryTree(db, householdId),
    ]);
    const paychecksId =
      tree.flatMap((g) => g.subcategories).find((s) => s.key === 'paychecks')?.id ?? null;
    return { templates, transactions, paychecksId };
  }, [db, householdId, dataVersion]);
}

/** A merchant like "Acme Corp Payroll" as an employer's name: "Acme Corp". */
function employerName(merchant: string): string {
  const name = merchant.replace(/\b(?:payroll|payrl|direct dep(?:osit)?|salary)\b.*$/i, '').trim();
  return name === '' ? merchant : name;
}

const failure = (e: unknown) => {
  if (!(e instanceof PaycheckChangeError)) console.error(e);
  return e instanceof PaycheckChangeError ? e.message : 'Couldn’t save. Try again.';
};

function FormError({ error }: { error: string | null }) {
  return (
    error && (
      <p className="form-error" role="alert">
        {error}
      </p>
    )
  );
}

/** One question: a step count, the question as the heading, its answer and Continue. */
function StepPage({
  title,
  step,
  steps,
  busy = false,
  children,
}: {
  title: string;
  step: number;
  steps: number;
  busy?: boolean;
  children: (titleId: string) => ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} aria-busy={busy || undefined}>
      <p className="small">
        Step {step + 1} of {steps}
      </p>
      <h1 id={titleId}>{title}</h1>
      {children(titleId)}
    </section>
  );
}

/**
 * Amounts to add up, like a calculator: type one, tap Add, type the next. Add keeps the
 * keyboard up. Tapping an amount takes it off. ESPP can subtract a refund.
 */
function SumField({
  labelledBy,
  totalLabel,
  entries,
  pending,
  currency,
  subtract,
  onPending,
  onEntries,
}: {
  labelledBy: string;
  totalLabel: string;
  entries: readonly Minor[];
  /** Typed, not added yet. */
  pending: Minor | null;
  currency: string;
  subtract: boolean;
  onPending: (amount: Minor | null) => void;
  onEntries: (entries: Minor[]) => void;
}) {
  const add = (sign: 1 | -1) => {
    if (pending === null) return;
    onEntries([...entries, sign === 1 ? pending : negate(pending)]);
    onPending(null);
  };
  // A button tapped with the keyboard up keeps the field focused, so the keyboard stays.
  const keepFocus = (e: { preventDefault: () => void }) => {
    e.preventDefault();
  };
  const sum = minor(entries.reduce((s, a) => s + a, 0));
  return (
    <div className="sum-field">
      <div className="sum-input">
        <AmountField
          aria-labelledby={labelledBy}
          enterKeyHint="done"
          value={pending}
          currency={currency}
          onChange={onPending}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(1);
            }
          }}
        />
        <button
          type="button"
          className="secondary"
          onPointerDown={keepFocus}
          onClick={() => {
            add(1);
          }}
        >
          Add
        </button>
        {subtract && (
          <button
            type="button"
            className="secondary"
            onPointerDown={keepFocus}
            onClick={() => {
              add(-1);
            }}
          >
            Subtract
          </button>
        )}
      </div>
      {entries.length > 0 && (
        <ul className="sum-entries" aria-label="Amounts">
          {entries.map((amount, i) => (
            <li key={`${String(i)}:${String(amount)}`}>
              <button
                type="button"
                className="sum-entry"
                aria-label={`Remove ${formatMoney(amount, currency)}`}
                onClick={() => {
                  onEntries(entries.filter((_, j) => j !== i));
                }}
              >
                {formatMoney(amount, currency)}
              </button>
            </li>
          ))}
        </ul>
      )}
      <dl className="group" aria-label={totalLabel}>
        <div className="value-row">
          <dt>Total</dt>
          <dd>{formatMoney(sum, currency)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** What each total's page says to add, from this period's column or the year to date. */
const ADD_HINT: Record<'period' | 'ytd', Record<Total, ReactNode>> = {
  period: {
    taxes: (
      <p className="muted">
        Add each tax on the stub, like federal, state, Social Security and Medicare.
      </p>
    ),
    retirement: <p className="muted">Add each 401(k) line, Roth included, or leave it empty.</p>,
    healthSavings: <p className="muted">Add your HSA contribution, or leave it empty.</p>,
    espp: (
      <p className="muted">
        Add your ESPP contribution and subtract any refund, or leave it empty.
      </p>
    ),
  },
  ytd: {
    taxes: (
      <p className="muted">
        Add each tax’s year-to-date amount, like federal, state, Social Security and Medicare.
      </p>
    ),
    retirement: (
      <p className="muted">Add each 401(k) line’s year-to-date amount, or leave it empty.</p>
    ),
    healthSavings: <p className="muted">Add your HSA year-to-date amount, or leave it empty.</p>,
    espp: (
      <p className="muted">
        Add your ESPP year-to-date amount and subtract any refund, or leave it empty.
      </p>
    ),
  },
};

/** A total's page: its amounts, added up; Continue takes an amount typed but not added. */
function TotalStep({
  title,
  step,
  steps,
  total,
  column,
  entries,
  currency,
  onDone,
}: {
  title: string;
  step: number;
  steps: number;
  total: Total;
  column: 'period' | 'ytd';
  entries: readonly Minor[];
  currency: string;
  onDone: (entries: Minor[]) => void;
}) {
  const [list, setList] = useState<Minor[]>([...entries]);
  const [pending, setPending] = useState<Minor | null>(null);
  return (
    <StepPage title={title} step={step} steps={steps}>
      {(titleId) => (
        <>
          {ADD_HINT[column][total]}
          <SumField
            labelledBy={titleId}
            totalLabel={`${title} total`}
            entries={list}
            pending={pending}
            currency={currency}
            subtract={total === 'espp'}
            onPending={setPending}
            onEntries={setList}
          />
          <button
            type="button"
            onClick={() => {
              const all = pending === null ? list : [...list, pending];
              setList(all);
              setPending(null);
              onDone(all);
            }}
          >
            Continue
          </button>
        </>
      )}
    </StepPage>
  );
}

/** A version's lines as value rows: gross pay, each deduction that isn't $0, take home. */
export function PayRows({
  gross,
  lines,
  takeHome,
  currency,
  label,
}: {
  gross: Minor;
  lines: readonly { name: string; amount: Minor }[];
  takeHome: Minor;
  currency: string;
  label: string;
}) {
  return (
    <dl className="group" aria-label={label}>
      <div className="value-row">
        <dt>Gross pay</dt>
        <dd>{formatMoney(gross, currency)}</dd>
      </div>
      {lines.map((line) => (
        <div key={line.name} className="value-row">
          <dt>{line.name}</dt>
          <dd>{formatMoney(negate(line.amount), currency)}</dd>
        </div>
      ))}
      <div className="value-row">
        <dt>Take home</dt>
        <dd>{formatMoney(takeHome, currency)}</dd>
      </div>
    </dl>
  );
}

/** A version's deductions, by name, leaving out those that are $0. */
export function versionLines(version: PayVersion): { name: string; amount: Minor }[] {
  const amounts = amountsOf(version);
  return DEDUCTIONS.filter((d) => amounts[d] !== 0).map((d) => ({
    name: DEDUCTION_NAME[d],
    amount: amounts[d],
  }));
}

/**
 * When the totals come to more than gross pay less take home, why, in the user's numbers, at
 * the top of the review.
 */
function Mismatch({ version, currency }: { version: PayVersion; currency: string }) {
  const money = (amount: number) => formatMoney(minor(amount), currency);
  const amounts = amountsOf(version);
  const typed = TOTALS.reduce((sum, key) => sum + amounts[key], 0);
  const room = version.gross - version.takeHome;
  return (
    <div className="card notice" role="alert">
      <p>
        <strong>This doesn’t add up</strong>
      </p>
      <p>
        Gross pay {money(version.gross)} minus take home {money(version.takeHome)} leaves{' '}
        {money(room)} for deductions.
      </p>
      <p>
        You entered {money(typed)}, {money(typed - room)} too much. Tap a row to change it.
      </p>
    </div>
  );
}

/**
 * The answers to check, like GOV.UK's check answers: each row goes back to its step. Benefits
 * is worked out, so it only shows, and only when it isn't negative.
 */
function ReviewRows({
  version,
  currency,
  label,
  onChange,
}: {
  version: PayVersion;
  currency: string;
  label: string;
  onChange: (step: (typeof SETUP_STEPS)[number]) => void;
}) {
  const amounts = amountsOf(version);
  const row = (name: string, amount: Minor, to: (typeof SETUP_STEPS)[number]) => (
    <button
      key={to}
      type="button"
      className="nav-row"
      onClick={() => {
        onChange(to);
      }}
    >
      <span>{name}</span>
      <span className="count">{formatMoney(amount, currency)}</span>
    </button>
  );
  return (
    <div className="group" role="group" aria-label={label}>
      {row('Gross pay', version.gross, 'gross')}
      {TOTALS.map((key) =>
        row(DEDUCTION_NAME[key], amounts[key] === 0 ? amounts[key] : negate(amounts[key]), key),
      )}
      {amounts.benefits >= 0 && (
        <div className="value-row">
          <span>{DEDUCTION_NAME.benefits}</span>
          <span className="count">{formatMoney(negate(amounts.benefits), currency)}</span>
        </div>
      )}
      {row('Take home', version.takeHome, 'deposit')}
    </div>
  );
}

const gone = <p role="alert">That paycheck no longer exists.</p>;

/** One page of setting up a paycheck, or updating it from a deposit on. */
export function PaycheckSetupStep({
  db,
  household,
  flow,
  step,
  dataVersion,
  onNext,
  onGoTo,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  flow: SetupFlow;
  step: number;
  dataVersion: number;
  onNext: () => void;
  /** Goes back to an earlier step, to change it. */
  onGoTo: (step: number) => void;
  onSaved: (template: PaycheckTemplate) => void;
}) {
  const draft = useDraft(flow.draft);
  const data = usePaycheckData(db, household.id, dataVersion);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') {
    return (
      <StepPage title={setupTitle(flow, step)} step={step} steps={SETUP_STEPS.length} busy>
        {() => <Skeleton shape="field" />}
      </StepPage>
    );
  }
  const { templates, transactions, paychecksId } = data.value;
  const template = flow.templateId
    ? (templates.find((p) => p.id === flow.templateId) ?? null)
    : null;
  if (flow.templateId && !template) return gone;
  const { currency } = household;
  const choices = setupDeposits(transactions, templates, template, paychecksId).slice(0, 40);
  const deposit = choices.find((t) => t.id === draft.depositId) ?? null;
  const name = SETUP_STEPS[step] ?? 'review';
  const steps = SETUP_STEPS.length;
  const title = setupTitle(flow, step);

  if (name === 'start') {
    const start = () => {
      if (!draft.started) {
        const from = choices.find((t) => t.id === flow.depositId) ?? choices[0];
        if (!from) return;
        const version = template && versionFor(template, from.date);
        flow.draft.set({
          started: true,
          depositId: from.id,
          name: template?.name ?? employerName(from.merchant),
          gross: version ? version.gross : null,
          parts: version ? copyParts(version.parts) : noParts(),
        });
      }
      onNext();
    };
    return (
      <StepPage title={title} step={step} steps={steps}>
        {() =>
          choices.length === 0 ? (
            <p className="muted">
              No deposits yet. Import a checking statement with a paycheck in it.
            </p>
          ) : (
            <>
              <p>Enter it once. Monarchy reuses it until your pay changes.</p>
              <ol className="steps">
                <li>Open 1 regular pay stub, not one for shares vesting.</li>
                <li>Use the column for this pay period, not year to date.</li>
                <li>Type each amount as the stub shows it. Monarchy adds them up.</li>
              </ol>
              <button type="button" onClick={start}>
                Start
              </button>
            </>
          )
        }
      </StepPage>
    );
  }

  if (!deposit) {
    return (
      <StepPage title={title} step={step} steps={steps}>
        {() => <p role="alert">That deposit no longer exists.</p>}
      </StepPage>
    );
  }

  if (name === 'deposit') {
    return (
      <StepPage title={title} step={step} steps={steps}>
        {() => (
          <>
            <label className="field">
              <span className="muted small">Deposit</span>
              <select
                value={deposit.id}
                onChange={(e) => {
                  flow.draft.set({ depositId: e.target.value });
                }}
              >
                {choices.map((t) => (
                  <option key={t.id} value={t.id}>
                    {formatDate(t.date)} · {formatMoney(t.amount, currency)} · {t.merchant}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="muted small">Employer</span>
              <input
                value={draft.name}
                autoComplete="off"
                placeholder="Like Acme"
                onChange={(e) => {
                  flow.draft.set({ name: e.target.value });
                }}
              />
            </label>
            <FormError error={error} />
            <button
              type="button"
              onClick={() => {
                if (draft.name.trim() === '') {
                  setError('Type the employer’s name.');
                  return;
                }
                setError(null);
                onNext();
              }}
            >
              Continue
            </button>
          </>
        )}
      </StepPage>
    );
  }

  if (name === 'gross') {
    return (
      <StepPage title={title} step={step} steps={steps}>
        {(titleId) => (
          <>
            <div className="field">
              <AmountField
                aria-labelledby={titleId}
                value={draft.gross}
                currency={currency}
                onChange={(gross) => {
                  flow.draft.set({ gross });
                }}
              />
            </div>
            <FormError error={error} />
            <button
              type="button"
              onClick={() => {
                if (draft.gross === null) {
                  setError('Type the gross pay from the stub.');
                  return;
                }
                if (draft.gross < deposit.amount) {
                  setError(
                    `That’s less than the deposit of ${formatMoney(deposit.amount, currency)}. Check the stub.`,
                  );
                  return;
                }
                setError(null);
                onNext();
              }}
            >
              Continue
            </button>
          </>
        )}
      </StepPage>
    );
  }

  if (name !== 'review') {
    return (
      <TotalStep
        title={title}
        step={step}
        steps={steps}
        total={name}
        column="period"
        entries={draft.parts[name]}
        currency={currency}
        onDone={(entries) => {
          flow.draft.set({ parts: { ...draft.parts, [name]: entries } });
          onNext();
        }}
      />
    );
  }

  const version: PayVersion | null =
    draft.gross === null
      ? null
      : { from: deposit.date, gross: draft.gross, takeHome: deposit.amount, parts: draft.parts };
  const over = version !== null && amountsOf(version).benefits < 0;

  async function save() {
    if (!version || !deposit) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await savePaycheck(db, household.id, {
        id: template?.id ?? null,
        name: draft.name,
        merchantKey: template?.merchantKey ?? merchantKey(deposit.merchant),
        version,
      });
      onSaved(saved);
    } catch (e) {
      setError(failure(e));
      setBusy(false);
    }
  }

  return (
    <StepPage title={title} step={step} steps={steps}>
      {() => (
        <>
          {version && over && <Mismatch version={version} currency={currency} />}
          {version && (
            <ReviewRows
              version={version}
              currency={currency}
              label={`${draft.name.trim()} paycheck`}
              onChange={(to) => {
                onGoTo(SETUP_STEPS.indexOf(to));
              }}
            />
          )}
          <FormError error={error} />
          {!over && version && (
            <button type="button" disabled={busy} onClick={() => void save()}>
              Save paycheck
            </button>
          )}
        </>
      )}
    </StepPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Check-in

export const CHECK_IN_STEPS = [
  'start',
  'date',
  'taxes',
  'retirement',
  'healthSavings',
  'espp',
  'shares',
  'review',
] as const;

interface CheckInDraft {
  started: boolean;
  date: IsoDate;
  ytd: Parts;
  restrictive: Minor | null;
  offset: Minor | null;
}

export interface CheckInFlow {
  kind: 'checkIn';
  templateId: Id;
  /** Null for a new check-in. */
  checkInId: Id | null;
  draft: Draft<CheckInDraft>;
}

export function checkInFlow(templateId: Id, checkInId: Id | null): CheckInFlow {
  return {
    kind: 'checkIn',
    templateId,
    checkInId,
    draft: new Draft<CheckInDraft>({
      started: false,
      date: todayIso(),
      ytd: noParts(),
      restrictive: null,
      offset: null,
    }),
  };
}

const CHECK_IN_TITLE: Record<(typeof CHECK_IN_STEPS)[number], string> = {
  start: 'Check in',
  date: 'Stub date',
  taxes: DEDUCTION_NAME.taxes,
  retirement: DEDUCTION_NAME.retirement,
  healthSavings: DEDUCTION_NAME.healthSavings,
  espp: DEDUCTION_NAME.espp,
  shares: 'Shares',
  review: 'Review',
};

export function checkInTitle(step: number): string {
  return CHECK_IN_TITLE[CHECK_IN_STEPS[step] ?? 'review'];
}

/** The check-in typed so far, as it would be saved; null while an amount can't be read. */
function draftCheckIn(draft: CheckInDraft, id: Id): CheckIn {
  const ytd: CheckIn['ytd'] = {};
  for (const key of TOTALS) {
    const entries = draft.ytd[key];
    if (entries.length > 0) ytd[key] = minor(entries.reduce((s, a) => s + a, 0));
  }
  return { id, date: draft.date, ytd, restrictive: draft.restrictive, offset: draft.offset };
}

/** One page of a check-in: a recent stub's year to date, which corrects the paychecks so far. */
export function CheckInStep({
  db,
  household,
  flow,
  step,
  dataVersion,
  onNext,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  flow: CheckInFlow;
  step: number;
  dataVersion: number;
  onNext: () => void;
  onSaved: () => void;
}) {
  const draft = useDraft(flow.draft);
  const data = usePaycheckData(db, household.id, dataVersion);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') {
    return (
      <StepPage title={checkInTitle(step)} step={step} steps={CHECK_IN_STEPS.length} busy>
        {() => <Skeleton shape="field" />}
      </StepPage>
    );
  }
  const template = data.value.templates.find((p) => p.id === flow.templateId);
  if (!template) return gone;
  const { currency } = household;
  const name = CHECK_IN_STEPS[step] ?? 'review';
  const steps = CHECK_IN_STEPS.length;
  const title = checkInTitle(step);
  const existing = template.checkIns.find((c) => c.id === flow.checkInId) ?? null;

  if (name === 'start') {
    const start = () => {
      if (!draft.started) {
        const ytd = noParts();
        for (const key of TOTALS) {
          const amount = existing?.ytd[key];
          if (amount !== undefined) ytd[key] = [amount];
        }
        flow.draft.set({
          started: true,
          date: existing?.date ?? todayIso(),
          ytd,
          restrictive: existing?.restrictive ?? null,
          offset: existing?.offset ?? null,
        });
      }
      onNext();
    };
    return (
      <StepPage title={title} step={step} steps={steps}>
        {() => (
          <>
            <ol className="steps">
              <li>Open your latest regular pay stub, not one for shares vesting.</li>
              <li>Use the year-to-date column.</li>
              <li>Check in every few months, and with the last stub of the year.</li>
            </ol>
            <button type="button" onClick={start}>
              Start
            </button>
          </>
        )}
      </StepPage>
    );
  }

  if (name === 'date') {
    return (
      <StepPage title={title} step={step} steps={steps}>
        {(titleId) => (
          <>
            <input
              type="date"
              aria-labelledby={titleId}
              value={draft.date}
              onChange={(e) => {
                flow.draft.set({ date: e.target.value });
              }}
            />
            <FormError error={error} />
            <button
              type="button"
              onClick={() => {
                if (draft.date === '') {
                  setError('Choose the date of the stub.');
                  return;
                }
                setError(null);
                onNext();
              }}
            >
              Continue
            </button>
          </>
        )}
      </StepPage>
    );
  }

  if (name === 'shares') {
    return (
      <StepPage title={title} step={step} steps={steps}>
        {() => (
          <>
            <p className="muted">
              The stock line, like Restrictive or RSU, and its offset. Or leave both empty.
            </p>
            <label className="field">
              <span className="muted small">Share income</span>
              <AmountField
                value={draft.restrictive}
                currency={currency}
                onChange={(restrictive) => {
                  flow.draft.set({ restrictive });
                }}
              />
            </label>
            <label className="field">
              <span className="muted small">Share offset</span>
              <AmountField
                value={draft.offset}
                currency={currency}
                onChange={(offset) => {
                  flow.draft.set({ offset });
                }}
              />
            </label>
            <FormError error={error} />
            <button
              type="button"
              onClick={() => {
                const { restrictive, offset } = draft;
                if ((restrictive === null) !== (offset === null)) {
                  setError('Type both amounts, or neither.');
                  return;
                }
                if (restrictive !== null && offset !== null) {
                  if (offset > restrictive) {
                    setError('The offset is more than the share income. Check the stub.');
                    return;
                  }
                }
                setError(null);
                onNext();
              }}
            >
              Continue
            </button>
          </>
        )}
      </StepPage>
    );
  }

  if (name !== 'review') {
    return (
      <TotalStep
        title={title}
        step={step}
        steps={steps}
        total={name}
        column="ytd"
        entries={draft.ytd[name]}
        currency={currency}
        onDone={(entries) => {
          flow.draft.set({ ytd: { ...draft.ytd, [name]: entries } });
          onNext();
        }}
      />
    );
  }

  const checkIn = draftCheckIn(draft, existing?.id ?? 'draft');
  const deposits = data.value.transactions.filter(
    (t) => templateOf(data.value.templates, t)?.id === template.id,
  );
  const changes = checkInChanges(template, deposits, checkIn);
  const changed = TOTALS.filter((key) => (changes.differences[key] ?? 0) !== 0);
  const asked = TOTALS.some((key) => checkIn.ytd[key] !== undefined);
  const saveable = asked || changes.shareTaxes !== 0;

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onSaved();
    } catch (e) {
      setError(failure(e));
      setBusy(false);
    }
  }

  return (
    <StepPage title={title} step={step} steps={steps}>
      {() => (
        <>
          {!saveable && (
            <div className="card notice" role="alert">
              <p>
                <strong>Nothing to check yet</strong>
              </p>
              <p>Go back and add at least 1 year-to-date total from the stub.</p>
            </div>
          )}
          {changed.length > 0 || changes.shareTaxes !== 0 ? (
            <>
              <dl className="group" aria-label="Changes">
                {changed.map((key) => (
                  <div key={key} className="value-row">
                    <dt>{DEDUCTION_NAME[key]}</dt>
                    <dd>
                      {formatMoney(minor(changes.differences[key] ?? 0), currency, {
                        signed: true,
                      })}
                    </dd>
                  </div>
                ))}
                {changes.shareTaxes !== 0 && (
                  <div className="value-row">
                    <dt>Taxes paid in shares</dt>
                    <dd>{formatMoney(minor(changes.shareTaxes), currency)}</dd>
                  </div>
                )}
              </dl>
              {changed.length > 0 && (
                <p className="muted">
                  Spread over {changes.paychecks}{' '}
                  {changes.paychecks === 1 ? 'paycheck' : 'paychecks'}.
                </p>
              )}
            </>
          ) : (
            saveable && <p className="muted">Your paychecks already match the stub.</p>
          )}
          <FormError error={error} />
          {saveable && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  saveCheckIn(db, household.id, template.id, {
                    ...checkIn,
                    id: existing?.id ?? null,
                  }),
                )
              }
            >
              Save check-in
            </button>
          )}
          {existing && (
            <button
              type="button"
              className="link-button danger"
              disabled={busy}
              onClick={() =>
                void run(() => deleteCheckIn(db, household.id, template.id, existing.id))
              }
            >
              Delete check-in
            </button>
          )}
        </>
      )}
    </StepPage>
  );
}
