import { useState } from 'react';
import type { Household, Id, Transaction } from '../domain/model';
import { abs, formatMoney, minor, negate } from '../domain/money';
import {
  needsUpdate,
  paycheckDifference,
  takeHome,
  templateOf,
  type PayLine,
  type PaycheckTemplate,
} from '../domain/paychecks';
import { deletePaycheck, listPaychecks } from '../storage/paychecks';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { formatDate } from './format';
import { Sheet } from './Sheet';
import { toError, useAsync } from './useAsync';

/** Gross pay, each deduction and what's left, as value rows. */
export function PayLines({
  gross,
  lines,
  net,
  currency,
  label,
}: {
  gross: number;
  lines: readonly PayLine[];
  net: number;
  currency: string;
  label: string;
}) {
  return (
    <dl className="group" aria-label={label}>
      <div className="value-row">
        <dt>Gross pay</dt>
        <dd>{formatMoney(minor(gross), currency)}</dd>
      </div>
      {lines.map((line, i) => (
        <div key={`${line.name}:${String(i)}`} className="value-row">
          <dt>{line.name}</dt>
          <dd>{formatMoney(negate(line.amount), currency)}</dd>
        </div>
      ))}
      <div className="value-row">
        <dt>Take home</dt>
        <dd>{formatMoney(minor(net), currency)}</dd>
      </div>
    </dl>
  );
}

/** Settings → Paychecks: a template per employer. */
export function PaychecksScreen({
  db,
  household,
  dataVersion,
  onAdd,
  onOpen,
}: {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  onAdd: () => void;
  onOpen: (id: Id) => void;
}) {
  const data = useAsync(() => listPaychecks(db, household.id), [db, household.id, dataVersion], {
    keepPrevious: true,
  });
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return null;
  return (
    <section aria-labelledby="paychecks-title">
      <h1 id="paychecks-title">Paychecks</h1>
      {data.value.length === 0 ? (
        <p className="muted">
          No paychecks yet. Add one from a pay stub to see gross pay and taxes in reports.
        </p>
      ) : (
        <div className="group">
          {data.value.map((p) => (
            <button
              key={p.id}
              type="button"
              className="nav-row"
              onClick={() => {
                onOpen(p.id);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={onAdd}>
        Add paycheck
      </button>
    </section>
  );
}

/** "$12.00 more" or "$12.00 less". */
function moreOrLess(difference: number, currency: string): string {
  const amount = formatMoney(abs(minor(difference)), currency);
  return difference > 0 ? `${amount} more` : `${amount} less`;
}

/**
 * One employer's paycheck: the template, a note when the latest deposit is more than 1% off it,
 * its share vests and its check-ins.
 */
export function PaycheckScreen({
  db,
  household,
  templateId,
  dataVersion,
  onUpdate,
  onVest,
  onCheckIn,
  onDeleted,
}: {
  db: MonarchyDb;
  household: Household;
  templateId: Id;
  dataVersion: number;
  /** Opens the template to update from a deposit (null: the newest). */
  onUpdate: (depositId: Id | null) => void;
  /** Opens a share vest; null adds one. */
  onVest: (vestId: Id | null) => void;
  /** Opens a check-in; null adds one. */
  onCheckIn: (checkInId: Id | null) => void;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = useAsync(
    async () => {
      const [templates, transactions] = await Promise.all([
        listPaychecks(db, household.id),
        listTransactions(db, household.id),
      ]);
      return { templates, transactions };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return null;
  const { templates, transactions } = data.value;
  const template = templates.find((p) => p.id === templateId);
  if (!template) return <p role="alert">That paycheck no longer exists.</p>;
  const { currency } = household;
  const latest = template.versions.at(-1);
  const newest = newestDeposit(templates, template, transactions);
  const off = newest && needsUpdate(template, newest);

  return (
    <section aria-labelledby="paycheck-title">
      <h1 id="paycheck-title">{template.name}</h1>
      {newest && off && (
        <div className="card">
          <p>
            Your {formatDate(newest.date)} paycheck was{' '}
            {moreOrLess(paycheckDifference(template, newest), currency)} than this template.
          </p>
          <button
            type="button"
            onClick={() => {
              onUpdate(newest.id);
            }}
          >
            Update template
          </button>
        </div>
      )}
      {latest && (
        <>
          <h2 className="section-title">
            {template.versions.length > 1 ? `Since ${formatDate(latest.from)}` : 'Template'}
          </h2>
          <PayLines
            gross={latest.gross}
            lines={latest.lines}
            net={takeHome(latest)}
            currency={currency}
            label="Template"
          />
        </>
      )}
      {!off && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            onUpdate(newest?.id ?? null);
          }}
        >
          Update template
        </button>
      )}

      <h2 className="section-title">Share vests</h2>
      {template.vests.length > 0 && (
        <div className="group">
          {template.vests.map((vest) => (
            <button
              key={vest.id}
              type="button"
              className="nav-row"
              onClick={() => {
                onVest(vest.id);
              }}
            >
              {formatDate(vest.date)} ·{' '}
              {formatMoney(minor(vest.lines.reduce((sum, l) => sum + l.amount, 0)), currency)}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onVest(null);
        }}
      >
        Add share vest
      </button>

      <h2 className="section-title">Check-ins</h2>
      {template.checkIns.length > 0 && (
        <div className="group">
          {template.checkIns.map((checkIn) => (
            <button
              key={checkIn.id}
              type="button"
              className="nav-row"
              onClick={() => {
                onCheckIn(checkIn.id);
              }}
            >
              {formatDate(checkIn.date)}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onCheckIn(null);
        }}
      >
        Add check-in
      </button>

      <div>
        <button
          type="button"
          className="link-button danger"
          onClick={() => {
            setError(null);
            setDeleting(true);
          }}
        >
          Delete paycheck
        </button>
      </div>
      {deleting && (
        <Sheet
          title={`Delete ${template.name}?`}
          onClose={() => {
            setDeleting(false);
          }}
        >
          <p>Its deposits will show as they came in, without gross pay and deductions.</p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              deletePaycheck(db, household.id, template.id)
                .then(() => {
                  setDeleting(false);
                  onDeleted();
                })
                .catch((e: unknown) => {
                  console.error(e);
                  setError('Couldn’t delete. Try again.');
                });
            }}
          >
            Delete paycheck
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setDeleting(false);
            }}
          >
            Keep it
          </button>
        </Sheet>
      )}
    </section>
  );
}

/** The template's newest deposit, if it has one. */
function newestDeposit(
  templates: readonly PaycheckTemplate[],
  template: PaycheckTemplate,
  transactions: readonly Transaction[],
): Transaction | null {
  let newest: Transaction | null = null;
  for (const t of transactions) {
    if (templateOf(templates, t)?.id !== template.id) continue;
    if (!newest || t.date > newest.date) newest = t;
  }
  return newest;
}
