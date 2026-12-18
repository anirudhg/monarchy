import { useState } from 'react';
import type { Household, Id, Transaction } from '../domain/model';
import { abs, formatMoney, minor } from '../domain/money';
import {
  needsUpdate,
  paycheckDifference,
  paycheckOffers,
  templateOf,
  type PaycheckTemplate,
} from '../domain/paychecks';
import { listCategoryTree } from '../storage/households';
import { deletePaycheck, listPaychecks } from '../storage/paychecks';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { formatDate } from './format';
import { PayRows, versionLines } from './PaycheckSetup';
import { Sheet } from './Sheet';
import { toError, useAsync } from './useAsync';
import { Loading } from './Loading';

/** Settings → Paychecks: one per employer. */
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
  if (data.status !== 'ready') return <Loading title="Paychecks" shape="rows" />;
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
export function moreOrLess(difference: number, currency: string): string {
  const amount = formatMoney(abs(minor(difference)), currency);
  return difference > 0 ? `${amount} more` : `${amount} less`;
}

/**
 * One employer's paycheck: what each one is made of, a note when the latest deposit is more
 * than 1% off, and its check-ins.
 */
export function PaycheckScreen({
  db,
  household,
  templateId,
  dataVersion,
  onUpdate,
  onCheckIn,
  onDeleted,
}: {
  db: MonarchyDb;
  household: Household;
  templateId: Id;
  dataVersion: number;
  /** Updates from a deposit on (null: the newest). */
  onUpdate: (depositId: Id | null) => void;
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
  if (data.status !== 'ready') return <Loading shape="rows" />;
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
            {moreOrLess(paycheckDifference(template, newest), currency)} than usual.
          </p>
          <button
            type="button"
            onClick={() => {
              onUpdate(newest.id);
            }}
          >
            Update paycheck
          </button>
        </div>
      )}
      {latest && (
        <>
          <h2 className="section-title">
            {template.versions.length > 1 ? `Since ${formatDate(latest.from)}` : 'Each paycheck'}
          </h2>
          <PayRows
            gross={latest.gross}
            lines={versionLines(latest)}
            takeHome={latest.takeHome}
            currency={currency}
            label="Each paycheck"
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
          Update paycheck
        </button>
      )}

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
        Check in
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

/** The offer to set up a paycheck: after an import, and on Cash flow. */
export function PaycheckOfferCard({
  onSetUp,
  onNotNow,
}: {
  onSetUp: () => void;
  onNotNow: () => void;
}) {
  return (
    <div className="card">
      <p>
        <strong>See your whole paycheck?</strong>
      </p>
      <p>Gross pay, taxes and savings from 1 pay stub, in your reports.</p>
      <button type="button" onClick={onSetUp}>
        Set up paycheck
      </button>
      <button type="button" className="secondary" onClick={onNotNow}>
        Not now
      </button>
    </div>
  );
}

/** The newest deposit that looks like a paycheck, while nothing's set up for it. */
export async function paycheckToSetUp(db: MonarchyDb, householdId: Id): Promise<Id | null> {
  const [templates, transactions, tree] = await Promise.all([
    listPaychecks(db, householdId),
    listTransactions(db, householdId),
    listCategoryTree(db, householdId),
  ]);
  if (templates.length > 0) return null;
  const paychecksId =
    tree.flatMap((g) => g.subcategories).find((s) => s.key === 'paychecks')?.id ?? null;
  return paycheckOffers(transactions, templates, paychecksId)[0]?.id ?? null;
}

/** After an import: the offer, while a paycheck came in and nothing's set up. */
export function PaycheckOffer({
  db,
  household,
  onSetUp,
}: {
  db: MonarchyDb;
  household: Household;
  onSetUp: (depositId: Id) => void;
}) {
  const [answered, setAnswered] = useState(false);
  const data = useAsync(() => paycheckToSetUp(db, household.id), [db, household.id]);
  if (answered || data.status !== 'ready' || data.value === null) return null;
  const depositId = data.value;
  return (
    <PaycheckOfferCard
      onSetUp={() => {
        setAnswered(true);
        onSetUp(depositId);
      }}
      onNotNow={() => {
        setAnswered(true);
      }}
    />
  );
}
