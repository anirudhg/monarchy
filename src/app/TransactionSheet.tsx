import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Rule, RuleCriteria, Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import { suggestRule } from '../domain/rules';
import type { UsageCounts } from '../domain/usage';
import { CategoryChangeError, setTransactionCategory } from '../storage/categories';
import type { MonarchyDb } from '../storage/schema';
import { addUsage } from '../storage/usage';
import { CategorySelect } from './CategorySelect';
import { formatDate } from './format';
import { RuleSheet } from './RuleSheet';
import { describeCriteria } from './ruleText';
import { Sheet } from './Sheet';

interface Props {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  transaction: Transaction;
  accountName: string;
  onClose: (changed: boolean) => void;
}

/** After filing by hand, every time: "Make a rule from this?" */
type Step =
  | { kind: 'file' }
  | { kind: 'offer'; subcategoryId: Id; suggestion: RuleCriteria }
  | { kind: 'rule'; subcategoryId: Id; suggestion: RuleCriteria };

export function TransactionSheet({
  db,
  household,
  tree,
  rules,
  transaction: t,
  accountName,
  onClose,
}: Props) {
  const [choice, setChoice] = useState<Id | null>(t.subcategoryId);
  const [step, setStep] = useState<Step>({ kind: 'file' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const record = (counts: UsageCounts) => {
    addUsage(db, household.id, counts).catch((e: unknown) => {
      console.error(e);
    });
  };

  const save = async () => {
    setBusy(true);
    try {
      await setTransactionCategory(db, household.id, t.id, choice);
      const entry = tree.find((e) => e.subcategories.some((s) => s.id === choice));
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
        task={{ kind: 'new', draft: { ...step.suggestion, subcategoryId: step.subcategoryId } }}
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
        <p>
          Filed under {subName}. A rule files matching transactions for you, now and in future
          imports.
        </p>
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
      <p className="muted small tx-description">
        On the statement: {t.description}
        {t.bankCategory && <> · Bank category: {t.bankCategory}</>}
      </p>
      <CategorySelect label="Category" tree={tree} value={choice} onChange={setChoice} allowNone />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy || choice === t.subcategoryId}
        onClick={() => void save()}
      >
        Save
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onClose(false);
        }}
      >
        Cancel
      </button>
    </Sheet>
  );
}
