import { useEffect, useState } from 'react';
import type { Account, Household, Id } from '../domain/model';
import { formatMoney } from '../domain/money';
import {
  choiceKey,
  compatibleAccounts,
  dateSpans,
  newAccountChoice,
  planBatch,
  readStatementFile,
  suggestAccount,
  type AccountChoice,
  type BatchPlan,
  type ReadFile,
} from '../import/batch';
import { FORMAT_LABEL, type ParsedStatement } from '../import/formats';
import type { ExistingTransaction, PlannedRow } from '../import/plan';
import { createAccount, listAccounts } from '../storage/accounts';
import { listRules } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { commitImport, importCoverage, transactionsNear } from '../storage/transactions';
import { AiOffer } from './AiOffer';
import { formatDate } from './format';

interface Props {
  db: MonarchyDb;
  household: Household;
  onImported: () => void;
  onDone: () => void;
  /** Opens "Set up AI"; `then` runs once a key is saved. */
  onSetUpAi: (then: () => void) => void;
  /** Starts AI categorizing (app-wide). */
  onStartAi: () => void;
}

type GoodFile = Extract<ReadFile, { ok: true }>;

interface Selected {
  file: GoodFile;
  choice: AccountChoice;
}

type Stage =
  | { name: 'pick' }
  | { name: 'reading'; done: number; total: number }
  | { name: 'preview'; selected: Selected[]; failed: Extract<ReadFile, { ok: false }>[] }
  | { name: 'saving' }
  | { name: 'done'; added: number; skipped: number }
  | { name: 'error'; message: string };

export function ImportScreen({ db, household, onImported, onDone, onSetUpAi, onStartAi }: Props) {
  const [stage, setStage] = useState<Stage>({ name: 'pick' });
  const [accounts, setAccounts] = useState<Account[]>([]);

  useEffect(() => {
    void listAccounts(db, household.id).then(setAccounts);
  }, [db, household.id, stage.name]);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const total = files.length;
    let done = 0;
    setStage({ name: 'reading', done, total });
    try {
      const read = await Promise.all(
        [...files].map(async (f): Promise<ReadFile> => {
          let file: ReadFile;
          try {
            file = readStatementFile(f.name, await f.text(), household.currency);
          } catch (error) {
            // iOS can fail to hand over a file, such as one still in iCloud.
            console.error(error);
            file = {
              fileName: f.name,
              ok: false,
              error: 'Couldn’t open this file. Try choosing it again.',
            };
          }
          done += 1;
          setStage({ name: 'reading', done, total });
          return file;
        }),
      );
      const current = await listAccounts(db, household.id);
      const good = read.filter((r): r is GoodFile => r.ok);
      setStage({
        name: 'preview',
        selected: good.map((file) => ({
          file,
          choice: suggestAccount(file.statement.format, file.hints, current),
        })),
        failed: read.filter((r): r is Extract<ReadFile, { ok: false }> => !r.ok),
      });
    } catch (error) {
      console.error(error);
      setStage({
        name: 'error',
        message: 'Something went wrong while reading the files. Nothing was imported.',
      });
    }
  }

  if (stage.name === 'reading') {
    return (
      <section>
        <h1>Import</h1>
        <p>
          Reading {stage.done.toLocaleString()} of {stage.total.toLocaleString()}{' '}
          {stage.total === 1 ? 'file' : 'files'}…
        </p>
        <progress
          className="import-progress"
          aria-label="Reading files"
          value={stage.done}
          max={stage.total}
        />
      </section>
    );
  }

  if (stage.name === 'pick') {
    return (
      <section>
        <h1>Import</h1>
        <p className="muted">
          Choose CSV exports from Chase (checking or credit card) or Amex. You can pick several
          files at once. Files that overlap are fine: nothing is counted twice.
        </p>
        <label className="file-button">
          Choose CSV files
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            onChange={(e) => {
              void onFiles(e.currentTarget.files);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </section>
    );
  }

  if (stage.name === 'preview') {
    return (
      <Preview
        db={db}
        household={household}
        accounts={accounts}
        selected={stage.selected}
        failed={stage.failed}
        onChange={(selected) => {
          setStage({ ...stage, selected });
        }}
        onCancel={() => {
          setStage({ name: 'pick' });
        }}
        onSave={async (plans, keep) => {
          setStage({ name: 'saving' });
          try {
            const result = await save(db, household, stage.selected, plans, keep);
            onImported();
            setStage({ name: 'done', ...result });
          } catch (error) {
            console.error(error);
            setStage({
              name: 'error',
              message: 'Something went wrong while saving. Nothing was imported.',
            });
          }
        }}
      />
    );
  }

  if (stage.name === 'saving') {
    return (
      <section>
        <h1>Import</h1>
        <p>Saving…</p>
      </section>
    );
  }

  if (stage.name === 'error') {
    return (
      <section>
        <h1>Import</h1>
        <p role="alert">{stage.message}</p>
        <button
          type="button"
          onClick={() => {
            setStage({ name: 'pick' });
          }}
        >
          Try again
        </button>
      </section>
    );
  }

  return (
    <section>
      <h1>Import</h1>
      <div className="card" role="status">
        <p>
          <strong>Added {stage.added.toLocaleString()} transactions.</strong>
        </p>
        {stage.skipped > 0 && (
          <p className="muted">Skipped {stage.skipped.toLocaleString()} already imported.</p>
        )}
      </div>
      <AiOffer db={db} household={household} onStart={onStartAi} onSetUpAi={onSetUpAi} />
      <button type="button" onClick={onDone}>
        See transactions
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setStage({ name: 'pick' });
        }}
      >
        Import more
      </button>
    </section>
  );
}

interface PreviewProps {
  db: MonarchyDb;
  household: Household;
  accounts: Account[];
  selected: Selected[];
  failed: Extract<ReadFile, { ok: false }>[];
  onChange: (selected: Selected[]) => void;
  onCancel: () => void;
  onSave: (plans: BatchPlan[], keep: ReadonlySet<string>) => Promise<void>;
}

/** Review identity for a near-match: file index plus the row's key. */
const reviewId = (fileIndex: number, row: PlannedRow) => `${String(fileIndex)}:${row.dedupKey}`;

function Preview({
  db,
  household,
  accounts,
  selected,
  failed,
  onChange,
  onCancel,
  onSave,
}: PreviewProps) {
  // Plans are tagged with the selection they were made for, so changing an
  // account shows "Checking…" until the new plans are ready.
  const [planned, setPlanned] = useState<{ for: Selected[]; plans: BatchPlan[] } | null>(null);
  const plans = planned?.for === selected ? planned.plans : null;
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const run = { cancelled: false };
    void (async () => {
      const files = selected.map((s) => {
        const coverage = importCoverage(
          s.file.statement.firstDate,
          s.file.statement.lastDate,
          s.file.hints,
        );
        return {
          fileName: s.file.fileName,
          statement: s.file.statement,
          accountKey: choiceKey(s.choice),
          covers: coverage && { from: coverage.coversFrom, to: coverage.coversTo },
        };
      });
      const existing = new Map<string, ExistingTransaction[]>();
      for (const [key, span] of dateSpans(files)) {
        // New accounts have nothing stored yet.
        if (!key.startsWith('new:'))
          existing.set(key, await transactionsNear(db, key, span.from, span.to));
      }
      if (!run.cancelled) setPlanned({ for: selected, plans: planBatch(files, existing) });
    })();
    return () => {
      run.cancelled = true;
    };
  }, [db, selected]);

  const totals = plans?.reduce(
    (sum, { plan }) => ({
      added: sum.added + plan.added.length,
      duplicates: sum.duplicates + plan.duplicates.length,
      review: sum.review + plan.review.length,
    }),
    { added: 0, duplicates: 0, review: 0 },
  );
  const keptCount = keep.size;

  return (
    <section>
      <h1>Import</h1>

      {failed.map((f) => (
        <div key={f.fileName} className="card notice" role="alert">
          <strong>{f.fileName}</strong>
          <p>{f.error}</p>
        </div>
      ))}

      {selected.map((s, i) => {
        const plan = plans?.[i]?.plan;
        return (
          <div key={`${s.file.fileName}-${String(i)}`} className="card">
            <strong className="file-name">{s.file.fileName}</strong>
            <p className="muted small">
              {FORMAT_LABEL[s.file.statement.format]} · {describeRange(s.file.statement)}
            </p>
            <AccountPicker
              file={s.file}
              accounts={accounts}
              choice={s.choice}
              onChange={(choice) => {
                onChange(selected.map((x, j) => (j === i ? { ...x, choice } : x)));
              }}
            />
            {s.file.statement.warnings.map((w) => (
              <p key={w} className="muted small">
                {w}
              </p>
            ))}
            {plan && (
              <p>
                {plan.added.length.toLocaleString()} new
                {plan.duplicates.length > 0 &&
                  ` · ${plan.duplicates.length.toLocaleString()} already imported`}
                {plan.review.length > 0 && ` · ${plan.review.length.toLocaleString()} to check`}
              </p>
            )}
          </div>
        );
      })}

      {plans?.some((p) => p.plan.review.length > 0) && (
        <div className="card">
          <h2 className="section-title">Possible duplicates</h2>
          <p className="muted small">
            These look like transactions you’ve already imported, with a slightly different date or
            description. They’re skipped unless you say they’re separate.
          </p>
          <ul className="plain-list">
            {plans.flatMap(({ plan }, fileIndex) =>
              plan.review.map((pair) => {
                const id = reviewId(fileIndex, pair.row);
                const kept = keep.has(id);
                return (
                  <li key={id} className="review-pair">
                    <div>
                      <strong>{pair.row.merchant}</strong>{' '}
                      {formatMoney(pair.row.amount, household.currency)}
                    </div>
                    <div className="muted small">
                      New: {formatDate(pair.row.date)} · Already imported:{' '}
                      {formatDate(pair.existing.date)}
                    </div>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={kept}
                        onChange={() => {
                          const next = new Set(keep);
                          if (kept) next.delete(id);
                          else next.add(id);
                          setKeep(next);
                        }}
                      />
                      It’s a separate transaction: add it
                    </label>
                  </li>
                );
              }),
            )}
          </ul>
        </div>
      )}

      {selected.length > 0 && (
        <button
          type="button"
          disabled={!plans}
          onClick={() => {
            if (plans) void onSave(plans, keep);
          }}
        >
          {totals
            ? `Import ${(totals.added + keptCount).toLocaleString()} transactions`
            : 'Checking for duplicates…'}
        </button>
      )}
      <button type="button" className="secondary" onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}

function describeRange(statement: ParsedStatement): string {
  if (!statement.firstDate || !statement.lastDate) return 'no transactions';
  return `${statement.rows.length.toLocaleString()} transactions, ${formatDate(statement.firstDate)} – ${formatDate(statement.lastDate)}`;
}

function AccountPicker({
  file,
  accounts,
  choice,
  onChange,
}: {
  file: GoodFile;
  accounts: Account[];
  choice: AccountChoice;
  onChange: (choice: AccountChoice) => void;
}) {
  const options = compatibleAccounts(file.statement.format, accounts);
  const fresh = newAccountChoice(file.statement.format, file.hints.last4);
  return (
    <label className="field">
      <span className="muted small">Account</span>
      <select
        value={choiceKey(choice)}
        onChange={(e) => {
          const value = e.currentTarget.value;
          onChange(value === choiceKey(fresh) ? fresh : { kind: 'existing', accountId: value });
        }}
      >
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
        <option value={choiceKey(fresh)}>
          New account: {fresh.kind === 'new' ? fresh.name : ''}
        </option>
      </select>
    </label>
  );
}

async function save(
  db: MonarchyDb,
  household: Household,
  selected: Selected[],
  plans: BatchPlan[],
  keep: ReadonlySet<string>,
): Promise<{ added: number; skipped: number }> {
  // Create each new account once, even if several files go into it.
  const accountIds = new Map<string, Id>();
  for (const { choice } of selected) {
    const key = choiceKey(choice);
    if (accountIds.has(key)) continue;
    if (choice.kind === 'existing') {
      accountIds.set(key, choice.accountId);
    } else {
      const account = await createAccount(db, {
        householdId: household.id,
        name: choice.name,
        institution: choice.institution,
        kind: choice.accountKind,
        last4: choice.last4,
        currency: household.currency,
      });
      accountIds.set(key, account.id);
    }
  }

  const rules = await listRules(db, household.id);
  let added = 0;
  let skipped = 0;
  for (const [i, { file, choice }] of selected.entries()) {
    const plan = plans[i]?.plan;
    const accountId = accountIds.get(choiceKey(choice));
    if (!plan || !accountId) continue;
    const coverage = importCoverage(file.statement.firstDate, file.statement.lastDate, file.hints);
    if (!coverage) continue;
    const kept = plan.review.filter((p) => keep.has(reviewId(i, p.row))).map((p) => p.row);
    const result = await commitImport(db, {
      householdId: household.id,
      accountId,
      source: file.statement.format,
      fileName: file.fileName,
      currency: household.currency,
      ...coverage,
      rowCount: file.statement.rows.length,
      rows: [...plan.added, ...kept],
      skippedCount: plan.duplicates.length + plan.review.length - kept.length,
      rules,
    });
    added += result.added;
    skipped += result.importRecord.duplicateCount;
  }
  return { added, skipped };
}
