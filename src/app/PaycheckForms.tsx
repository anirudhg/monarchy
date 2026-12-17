import { useState, type SyntheticEvent } from 'react';
import type { CategoryTree } from '../domain/categories';
import { merchantKey } from '../domain/merchantKey';
import type { Household, Id, IsoDate, Transaction } from '../domain/model';
import { amountText, formatMoney, minor, parseAmount, type Minor } from '../domain/money';
import {
  guessLineKey,
  isPaycheck,
  templateOf,
  versionFor,
  type PayLine,
  type PaycheckTemplate,
} from '../domain/paychecks';
import { listCategoryTree } from '../storage/households';
import {
  deleteCheckIn,
  deleteVest,
  listPaychecks,
  PaycheckChangeError,
  saveCheckIn,
  savePaycheck,
  saveVest,
} from '../storage/paychecks';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { CategorySelect } from './CategorySelect';
import { formatDate, todayIso } from './format';
import { toError, useAsync } from './useAsync';

/**
 * The forms behind Settings → Paychecks (decision 0029): a template typed from a pay stub, a
 * share vest's tax lines, and a year-to-date check-in. Each is a page, not a sheet: they're
 * long, and typed into with the keyboard up.
 */

interface Loaded {
  templates: PaycheckTemplate[];
  transactions: Transaction[];
  tree: CategoryTree[];
}

function usePaycheckData(db: MonarchyDb, householdId: Id, dataVersion: number) {
  return useAsync<Loaded>(async () => {
    const [templates, transactions, tree] = await Promise.all([
      listPaychecks(db, householdId),
      listTransactions(db, householdId),
      listCategoryTree(db, householdId),
    ]);
    return { templates, transactions, tree };
  }, [db, householdId, dataVersion]);
}

/** A deduction being typed: its amount as text, and whether its category was picked by hand. */
interface LineDraft {
  key: number;
  name: string;
  amount: string;
  subcategoryId: Id | null;
  picked: boolean;
}

let nextKey = 0;
const blankLine = (): LineDraft => ({
  key: ++nextKey,
  name: '',
  amount: '',
  subcategoryId: null,
  picked: false,
});

function draftsOf(lines: readonly PayLine[], currency: string, withAmounts = true): LineDraft[] {
  return lines.map((line) => ({
    key: ++nextKey,
    name: line.name,
    amount: withAmounts ? amountText(line.amount, currency) : '',
    subcategoryId: line.subcategoryId,
    picked: true,
  }));
}

/** The built-in sub-category with this key, if it's still there. */
function subByKey(tree: readonly CategoryTree[], key: string): Id | null {
  return tree.flatMap((g) => g.subcategories).find((s) => s.key === key)?.id ?? null;
}

type Read = { ok: true; value: Minor | null } | { ok: false };

/** A typed amount: null when left empty. */
function readAmount(text: string, currency: string): Read {
  if (text.trim() === '') return { ok: true, value: null };
  const parsed = parseAmount(text, currency);
  return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
}

/** The lines typed, leaving out empty ones; null if one can't be read. */
function readLines(drafts: readonly LineDraft[], currency: string): PayLine[] | null {
  const lines: PayLine[] = [];
  for (const draft of drafts) {
    const amount = readAmount(draft.amount, currency);
    if (!amount.ok) return null;
    if (draft.name.trim() === '' && amount.value === null) continue;
    if (draft.name.trim() === '' || amount.value === null) return null;
    lines.push({
      name: draft.name.trim(),
      amount: amount.value,
      subcategoryId: draft.subcategoryId,
    });
  }
  return lines;
}

const total = (lines: readonly PayLine[]) => lines.reduce((sum, line) => sum + line.amount, 0);

/** Deductions as rows to type into: a name, an amount and a category each. */
function LinesEditor({
  drafts,
  onChange,
  tree,
  addLabel,
}: {
  drafts: LineDraft[];
  onChange: (drafts: LineDraft[]) => void;
  tree: readonly CategoryTree[];
  addLabel: string;
}) {
  const update = (key: number, change: Partial<LineDraft>) => {
    onChange(drafts.map((d) => (d.key === key ? { ...d, ...change } : d)));
  };
  return (
    <>
      {drafts.map((draft, index) => (
        <div
          key={draft.key}
          className="card pay-line"
          role="group"
          aria-label={draft.name.trim() || `Line ${String(index + 1)}`}
        >
          <label className="field">
            <span className="muted small">Name</span>
            <input
              value={draft.name}
              autoComplete="off"
              onChange={(e) => {
                const name = e.target.value;
                update(draft.key, {
                  name,
                  ...(!draft.picked && { subcategoryId: subByKey(tree, guessLineKey(name)) }),
                });
              }}
            />
          </label>
          <label className="field">
            <span className="muted small">Amount</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              value={draft.amount}
              onChange={(e) => {
                update(draft.key, { amount: e.target.value });
              }}
            />
          </label>
          <CategorySelect
            label="Category"
            tree={tree}
            value={draft.subcategoryId}
            onChange={(subcategoryId) => {
              update(draft.key, { subcategoryId, picked: true });
            }}
          />
          <button
            type="button"
            className="link-button"
            onClick={() => {
              onChange(drafts.filter((d) => d.key !== draft.key));
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onChange([...drafts, blankLine()]);
        }}
      >
        {addLabel}
      </button>
    </>
  );
}

function FormError({ error }: { error: string | null }) {
  return (
    error && (
      <p className="form-error" role="alert">
        {error}
      </p>
    )
  );
}

const failure = (e: unknown) => {
  if (!(e instanceof PaycheckChangeError)) console.error(e);
  return e instanceof PaycheckChangeError ? e.message : 'Couldn’t save. Try again.';
};

/** Deposits to start a template from: money in, income first, newest first. */
function depositChoices(loaded: Loaded, template: PaycheckTemplate | null): Transaction[] {
  const newest = [...loaded.transactions].sort((a, b) => b.date.localeCompare(a.date));
  if (template) return newest.filter((t) => isPaycheck(template, t)).slice(0, 40);
  const income = new Set(
    loaded.tree
      .filter((g) => g.category.kind === 'income')
      .flatMap((g) => g.subcategories.map((s) => s.id)),
  );
  const free = newest.filter((t) => t.amount > 0 && !templateOf(loaded.templates, t));
  const isIncome = (t: Transaction) => t.subcategoryId !== null && income.has(t.subcategoryId);
  return [...free.filter(isIncome), ...free.filter((t) => !isIncome(t))].slice(0, 40);
}

/**
 * A paycheck template, new or updated from a deposit on: gross pay and each deduction, typed
 * from the stub, until gross minus deductions matches the deposit, as "Left to split" works in
 * Quicken Simplifi and "Remaining" in YNAB.
 */
export function PaycheckForm({
  db,
  household,
  templateId,
  depositId,
  dataVersion,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  /** Null for a new template. */
  templateId: Id | null;
  /** The deposit to update from; null for the newest. */
  depositId: Id | null;
  dataVersion: number;
  onSaved: (template: PaycheckTemplate) => void;
}) {
  const data = usePaycheckData(db, household.id, dataVersion);
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return null;
  const template = templateId
    ? (data.value.templates.find((p) => p.id === templateId) ?? null)
    : null;
  if (templateId && !template) {
    return <p role="alert">That paycheck no longer exists.</p>;
  }
  return (
    <PaycheckFormBody
      db={db}
      household={household}
      loaded={data.value}
      template={template}
      depositId={depositId}
      onSaved={onSaved}
    />
  );
}

function PaycheckFormBody({
  db,
  household,
  loaded,
  template,
  depositId,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  loaded: Loaded;
  template: PaycheckTemplate | null;
  depositId: Id | null;
  onSaved: (template: PaycheckTemplate) => void;
}) {
  const { currency } = household;
  const choices = depositChoices(loaded, template);
  const [depositPick, setDepositPick] = useState<Id | null>(
    choices.find((t) => t.id === depositId)?.id ?? choices[0]?.id ?? null,
  );
  const deposit = choices.find((t) => t.id === depositPick) ?? null;
  const start = template && versionFor(template, deposit?.date ?? todayIso());
  const [name, setName] = useState(template?.name ?? '');
  const [gross, setGross] = useState(start ? amountText(start.gross, currency) : '');
  const [drafts, setDrafts] = useState<LineDraft[]>(
    start ? draftsOf(start.lines, currency) : [blankLine()],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!deposit) {
    return (
      <section>
        <h1>New paycheck</h1>
        <p className="muted">No deposits yet. Import a checking statement with a paycheck in it.</p>
      </section>
    );
  }

  const grossRead = readAmount(gross, currency);
  const lines = readLines(drafts, currency);
  const takeHome =
    grossRead.ok && grossRead.value !== null && lines ? grossRead.value - total(lines) : null;
  const left = takeHome === null ? null : deposit.amount - takeHome;

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (!deposit) return;
    setError(null);
    if (name.trim() === '') {
      setError('Type the employer’s name.');
      return;
    }
    if (!grossRead.ok || grossRead.value === null || grossRead.value <= 0) {
      setError('Type the gross pay from the stub, like 5,000.00.');
      return;
    }
    if (!lines) {
      setError('Give each deduction a name and an amount.');
      return;
    }
    if (left === null || Math.abs(left) * 100 > deposit.amount) {
      setError(
        `That’s ${formatMoney(minor(Math.abs(left ?? 0)), currency)} off the deposit. Check the amounts.`,
      );
      return;
    }
    setBusy(true);
    try {
      const saved = await savePaycheck(db, household.id, {
        id: template?.id ?? null,
        name,
        merchantKey: template?.merchantKey ?? merchantKey(deposit.merchant),
        version: { from: deposit.date, gross: grossRead.value, lines },
      });
      onSaved(saved);
    } catch (e) {
      setError(failure(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} aria-labelledby="paycheck-form-title">
      <h1 id="paycheck-form-title">{template ? 'Update template' : 'New paycheck'}</h1>
      <label className="field">
        <span className="muted small">Employer</span>
        <input
          value={name}
          autoComplete="off"
          placeholder="Like Acme"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </label>
      <label className="field">
        <span className="muted small">{template ? 'From' : 'Deposit'}</span>
        <select
          value={deposit.id}
          onChange={(e) => {
            setDepositPick(e.target.value);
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
        <span className="muted small">Gross pay</span>
        <input
          inputMode="decimal"
          autoComplete="off"
          value={gross}
          onChange={(e) => {
            setGross(e.target.value);
          }}
        />
      </label>
      <h2 className="section-title">Deductions</h2>
      <LinesEditor
        drafts={drafts}
        onChange={setDrafts}
        tree={loaded.tree}
        addLabel="Add deduction"
      />
      <dl className="group" aria-label="Take home">
        <div className="value-row">
          <dt>Take home</dt>
          <dd>{takeHome === null ? '—' : formatMoney(minor(takeHome), currency)}</dd>
        </div>
        <div className="value-row">
          <dt>Deposit</dt>
          <dd>{formatMoney(deposit.amount, currency)}</dd>
        </div>
        <div className="value-row">
          <dt>Left to match</dt>
          <dd>{left === null ? '—' : formatMoney(minor(left), currency)}</dd>
        </div>
      </dl>
      <FormError error={error} />
      <button type="submit" disabled={busy}>
        Save
      </button>
    </form>
  );
}

/** Finds a template, or says it's gone. */
function useTemplate(db: MonarchyDb, household: Household, templateId: Id, dataVersion: number) {
  const data = usePaycheckData(db, household.id, dataVersion);
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return { loaded: null, template: null };
  return {
    loaded: data.value,
    template: data.value.templates.find((p) => p.id === templateId) ?? null,
  };
}

const gone = <p role="alert">That paycheck no longer exists.</p>;

/**
 * Shares withheld for taxes at a vest (decision 0029): the date and the tax lines from the vest's
 * stub, which count as RSU Income and Taxes of the same amount.
 */
export function VestForm({
  db,
  household,
  templateId,
  vestId,
  dataVersion,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  templateId: Id;
  /** Null for a new vest. */
  vestId: Id | null;
  dataVersion: number;
  onSaved: () => void;
}) {
  const { loaded, template } = useTemplate(db, household, templateId, dataVersion);
  if (!loaded) return null;
  if (!template) return gone;
  return (
    <VestFormBody
      db={db}
      household={household}
      tree={loaded.tree}
      template={template}
      vestId={vestId}
      onSaved={onSaved}
    />
  );
}

function VestFormBody({
  db,
  household,
  tree,
  template,
  vestId,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  tree: CategoryTree[];
  template: PaycheckTemplate;
  vestId: Id | null;
  onSaved: () => void;
}) {
  const { currency } = household;
  const vest = template.vests.find((v) => v.id === vestId) ?? null;
  const taxes = subByKey(tree, 'taxes');
  const latest = template.versions.at(-1);
  const [date, setDate] = useState<IsoDate>(vest?.date ?? todayIso());
  const [drafts, setDrafts] = useState<LineDraft[]>(() => {
    if (vest) return draftsOf(vest.lines, currency);
    // The template's tax lines, to fill in.
    const taxLines = latest?.lines.filter((l) => l.subcategoryId === taxes) ?? [];
    return taxLines.length > 0 ? draftsOf(taxLines, currency, false) : [blankLine()];
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = readLines(drafts, currency);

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

  function save(event: SyntheticEvent) {
    event.preventDefault();
    if (!lines || lines.length === 0) {
      setError('Give each tax line a name and an amount.');
      return;
    }
    if (date === '') {
      setError('Choose the date of the vest.');
      return;
    }
    void run(() => saveVest(db, household.id, template.id, { id: vest?.id ?? null, date, lines }));
  }

  return (
    <form onSubmit={save} aria-labelledby="vest-title">
      <h1 id="vest-title">Share vest</h1>
      <label className="field">
        <span className="muted small">Date</span>
        <input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
      </label>
      <h2 className="section-title">Taxes</h2>
      <LinesEditor drafts={drafts} onChange={setDrafts} tree={tree} addLabel="Add line" />
      <dl className="group" aria-label="Vest total">
        <div className="value-row">
          <dt>RSU Income</dt>
          <dd>{lines ? formatMoney(minor(total(lines)), currency) : '—'}</dd>
        </div>
      </dl>
      <FormError error={error} />
      <button type="submit" disabled={busy}>
        Save
      </button>
      {vest && (
        <button
          type="button"
          className="link-button danger"
          disabled={busy}
          onClick={() => void run(() => deleteVest(db, household.id, template.id, vest.id))}
        >
          Delete vest
        </button>
      )}
    </form>
  );
}

/** Every deduction name in a template and its vests, newest version first. */
function lineNames(template: PaycheckTemplate): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const key = name.trim().toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(name);
  };
  for (const line of template.versions.at(-1)?.lines ?? []) add(line.name);
  for (const vest of template.vests) for (const line of vest.lines) add(line.name);
  return names;
}

/**
 * A year-to-date check-in: each deduction's total so far this year, from the latest stub.
 * The differences are spread over the paychecks since the last check-in.
 */
export function CheckInForm({
  db,
  household,
  templateId,
  checkInId,
  dataVersion,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  templateId: Id;
  /** Null for a new check-in. */
  checkInId: Id | null;
  dataVersion: number;
  onSaved: () => void;
}) {
  const { loaded, template } = useTemplate(db, household, templateId, dataVersion);
  if (!loaded) return null;
  if (!template) return gone;
  return (
    <CheckInFormBody
      db={db}
      household={household}
      template={template}
      checkInId={checkInId}
      onSaved={onSaved}
    />
  );
}

function CheckInFormBody({
  db,
  household,
  template,
  checkInId,
  onSaved,
}: {
  db: MonarchyDb;
  household: Household;
  template: PaycheckTemplate;
  checkInId: Id | null;
  onSaved: () => void;
}) {
  const { currency } = household;
  const checkIn = template.checkIns.find((c) => c.id === checkInId) ?? null;
  const names = lineNames(template);
  for (const line of checkIn?.ytd ?? [])
    if (!names.some((n) => n.trim().toLowerCase() === line.name.trim().toLowerCase()))
      names.push(line.name);
  const [date, setDate] = useState<IsoDate>(checkIn?.date ?? todayIso());
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      names.map((name) => {
        const found = checkIn?.ytd.find(
          (l) => l.name.trim().toLowerCase() === name.trim().toLowerCase(),
        );
        return [name, found ? amountText(found.amount, currency) : ''];
      }),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  function save(event: SyntheticEvent) {
    event.preventDefault();
    const ytd: { name: string; amount: Minor }[] = [];
    for (const name of names) {
      const read = readAmount(amounts[name] ?? '', currency);
      if (!read.ok) {
        setError(`Check the amount for ${name}.`);
        return;
      }
      if (read.value !== null) ytd.push({ name, amount: read.value });
    }
    if (ytd.length === 0) {
      setError('Type at least 1 total from the stub.');
      return;
    }
    if (date === '') {
      setError('Choose the date of the stub.');
      return;
    }
    void run(() =>
      saveCheckIn(db, household.id, template.id, { id: checkIn?.id ?? null, date, ytd }),
    );
  }

  return (
    <form onSubmit={save} aria-labelledby="check-in-title">
      <h1 id="check-in-title">Check-in</h1>
      <label className="field">
        <span className="muted small">Stub date</span>
        <input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
      </label>
      <h2 className="section-title">Year to date</h2>
      {names.map((name) => (
        <label key={name} className="field">
          <span className="muted small">{name}</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amounts[name] ?? ''}
            onChange={(e) => {
              setAmounts({ ...amounts, [name]: e.target.value });
            }}
          />
        </label>
      ))}
      <FormError error={error} />
      <button type="submit" disabled={busy}>
        Save
      </button>
      {checkIn && (
        <button
          type="button"
          className="link-button danger"
          disabled={busy}
          onClick={() => void run(() => deleteCheckIn(db, household.id, template.id, checkIn.id))}
        >
          Delete check-in
        </button>
      )}
    </form>
  );
}
