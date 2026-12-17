import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Rule, RuleCriteria, Transaction } from '../domain/model';
import { formatMoney, minor } from '../domain/money';
import { usageForPick, type NewSubcategoryOffer, type PickSource } from '../domain/picker';
import {
  checkInAdjustments,
  deductionSubcategories,
  needsUpdate,
  paycheckBreakdown,
  paycheckDifference,
  paycheckOffers,
  templateOf,
} from '../domain/paychecks';
import { suggestRule } from '../domain/rules';
import type { UsageCounts } from '../domain/usage';
import { CategoryChangeError } from '../storage/categories';
import { listPaychecks } from '../storage/paychecks';
import { loadGuesses, pickCategory } from '../storage/picker';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { addUsage } from '../storage/usage';
import { CategoryPicker } from './CategoryPicker';
import { formatDate } from './format';
import { NewSubcategorySheet } from './NewSubcategorySheet';
import { moreOrLess } from './Paychecks';
import { PayRows } from './PaycheckSetup';
import { RuleSheet } from './RuleSheet';
import { describeCriteria } from './ruleText';
import { Sheet } from './Sheet';
import { useAsync } from './useAsync';

interface Props {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  transaction: Transaction;
  accountName: string;
  onClose: (changed: boolean) => void;
  /** Sets up a paycheck from this deposit, or updates its own (templateId). Absent: no button. */
  onSetUpPaycheck?: ((templateId: Id | null, depositId: Id) => void) | undefined;
}

/**
 * The transaction, its category and up to 3 one-tap guesses; "pick" is the full picker.
 * A pick saves straight away. After filing by hand, every time: "Make a rule from this?"
 */
type Step =
  | { kind: 'file' }
  | { kind: 'pick' }
  | { kind: 'new'; offer: NewSubcategoryOffer }
  | { kind: 'offer'; subcategoryId: Id; suggestion: RuleCriteria }
  | { kind: 'rule'; subcategoryId: Id; suggestion: RuleCriteria };

export function TransactionSheet({
  db,
  household,
  tree: treeProp,
  rules,
  transaction: t,
  accountName,
  onClose,
  onSetUpPaycheck,
}: Props) {
  // Grows when a sub-category is made from the picker's search.
  const [tree, setTree] = useState(treeProp);
  const [step, setStep] = useState<Step>({ kind: 'file' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const record = (counts: UsageCounts) => {
    addUsage(db, household.id, counts).catch((e: unknown) => {
      console.error(e);
    });
  };

  const guesses = useAsync(
    () => loadGuesses(db, household.id, t, treeProp),
    [db, household.id, t, treeProp],
  );

  // A paycheck: its gross pay and deductions, as reports count them (decision 0029); or a
  // deposit that looks like one, with nothing set up.
  const paycheck = useAsync(async () => {
    if (t.amount <= 0) return null;
    const templates = await listPaychecks(db, household.id);
    const template = templateOf(templates, t);
    const subs = treeProp.flatMap((g) => g.subcategories);
    if (!template) {
      const paychecksId = subs.find((s) => s.key === 'paychecks')?.id ?? null;
      return { template: null, offer: paycheckOffers([t], templates, paychecksId).length > 0 };
    }
    const deposits = (await listTransactions(db, household.id)).filter(
      (d) => templateOf(templates, d)?.id === template.id,
    );
    return {
      template,
      breakdown: paycheckBreakdown(
        template,
        t,
        checkInAdjustments(template, deposits),
        deductionSubcategories(subs),
      ),
    };
  }, [db, household.id, t, treeProp]);

  // With no guess from the search: the category it's in now, else of the first suggestion.
  const guessCategory = (offer: NewSubcategoryOffer): NewSubcategoryOffer => {
    if (offer.categoryId !== null) return offer;
    const first = guesses.status === 'ready' ? guesses.value[0] : undefined;
    const sub = t.subcategoryId ?? first?.id;
    const entry = tree.find((e) => e.subcategories.some((s) => s.id === sub));
    return { ...offer, categoryId: entry?.category.id ?? null };
  };

  const pick = async (choice: Id | null, source: PickSource, current = tree) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await pickCategory(db, household.id, t.id, choice);
      record(usageForPick(source));
      const entry = current.find((e) => e.subcategories.some((s) => s.id === choice));
      if (choice === null || !entry) {
        onClose(true);
        return;
      }
      setStep({
        kind: 'offer',
        subcategoryId: choice,
        suggestion: suggestRule(t, entry.category.kind),
      });
      record({ 'rulePrompt.shown': 1 });
      setBusy(false);
    } catch (e) {
      setStep({ kind: 'file' });
      if (!(e instanceof CategoryChangeError)) console.error(e);
      setError(
        e instanceof CategoryChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setBusy(false);
    }
  };

  if (step.kind === 'rule') {
    return (
      <RuleSheet
        db={db}
        household={household}
        tree={tree}
        rules={rules}
        task={{
          kind: 'new',
          draft: { ...step.suggestion, subcategoryId: step.subcategoryId },
          amount: minor(Math.abs(t.amount)),
        }}
        onClose={() => {
          // The transaction itself was already saved.
          onClose(true);
        }}
      />
    );
  }

  if (step.kind === 'offer') {
    const subName =
      tree.flatMap((e) => e.subcategories).find((s) => s.id === step.subcategoryId)?.name ?? '';
    return (
      <Sheet
        title="Make a rule from this?"
        onClose={() => {
          onClose(true);
        }}
      >
        <p>Categorized as {subName}.</p>
        <p className="muted small">
          {describeCriteria(step.suggestion, household.currency)} → {subName}
        </p>
        <button
          type="button"
          onClick={() => {
            record({ 'rulePrompt.accepted': 1 });
            setStep({ ...step, kind: 'rule' });
          }}
        >
          Make a rule
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            onClose(true);
          }}
        >
          Not now
        </button>
      </Sheet>
    );
  }

  if (step.kind === 'new') {
    return (
      <NewSubcategorySheet
        db={db}
        household={household}
        tree={tree}
        offer={step.offer}
        onBack={() => {
          setStep({ kind: 'pick' });
        }}
        onSaved={(subcategory) => {
          const grown = tree.map((e) =>
            e.category.id === subcategory.categoryId
              ? { ...e, subcategories: [...e.subcategories, subcategory] }
              : e,
          );
          setTree(grown);
          void pick(subcategory.id, { from: 'new' }, grown);
        }}
      />
    );
  }

  if (step.kind === 'pick') {
    return (
      <CategoryPicker
        tree={tree}
        current={t.subcategoryId}
        onPick={(choice, source) => void pick(choice, source)}
        onNew={(offer) => {
          setStep({ kind: 'new', offer: guessCategory(offer) });
        }}
        onBack={(searched) => {
          if (searched) record({ 'picker.searchNoPick': 1 });
          setStep({ kind: 'file' });
        }}
      />
    );
  }

  const currentName =
    tree.flatMap((e) => e.subcategories).find((s) => s.id === t.subcategoryId)?.name ??
    'Uncategorized';
  const suggested = guesses.status === 'ready' ? guesses.value : [];

  return (
    <Sheet
      title={t.merchant}
      onClose={() => {
        onClose(false);
      }}
    >
      <p className="tx-sheet-amount">
        {formatMoney(t.amount, t.currency, { signed: t.amount > 0 })}
      </p>
      <p className="muted small">
        {formatDate(t.date)} · {accountName}
      </p>
      {sameText(t.description, t.merchant) ? null : (
        <p className="muted small bank-text">Bank text: {t.description}</p>
      )}
      <button
        type="button"
        className="field-button"
        aria-label={`Category: ${currentName}`}
        onClick={() => {
          setStep({ kind: 'pick' });
        }}
      >
        <span className="muted small">Category</span>
        <span className="field-button-value">
          {currentName}
          <span aria-hidden="true"> ›</span>
        </span>
      </button>
      {suggested.length > 0 && (
        <div role="group" aria-label="Suggested" className="guesses">
          <span className="muted small" aria-hidden="true">
            Suggested
          </span>
          <div className="guess-buttons">
            {suggested.map((option) => (
              <button
                key={option.id}
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void pick(option.id, { from: 'guess' })}
              >
                {option.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {paycheck.status === 'ready' && paycheck.value?.template && (
        <section className="sheet-section" aria-label="Paycheck">
          <PayRows
            gross={paycheck.value.breakdown.gross}
            lines={paycheck.value.breakdown.lines}
            takeHome={paycheck.value.breakdown.takeHome}
            currency={t.currency}
            label={`${paycheck.value.template.name} paycheck`}
          />
          {needsUpdate(paycheck.value.template, t) && (
            <div className="card">
              <p>
                {moreOrLess(paycheckDifference(paycheck.value.template, t), t.currency)} than your
                usual {paycheck.value.template.name} paycheck.
              </p>
              {onSetUpPaycheck && (
                <button
                  type="button"
                  onClick={() => {
                    const id = paycheck.value?.template?.id;
                    onClose(false);
                    if (id) onSetUpPaycheck(id, t.id);
                  }}
                >
                  Update paycheck
                </button>
              )}
            </div>
          )}
        </section>
      )}
      {paycheck.status === 'ready' && paycheck.value?.offer && onSetUpPaycheck && (
        <div className="card">
          <p>See this paycheck’s gross pay, taxes and savings in your reports.</p>
          <button
            type="button"
            onClick={() => {
              onClose(false);
              onSetUpPaycheck(null, t.id);
            }}
          >
            Set up paycheck
          </button>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onClose(false);
        }}
      >
        Close
      </button>
    </Sheet>
  );
}

/** Whether the bank's text says the same as the name, ignoring case and spacing. */
function sameText(description: string, merchant: string): boolean {
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toUpperCase();
  return plain(description) === plain(merchant);
}
