import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Rule, RuleCriteria, Tag, Transaction } from '../domain/model';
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
import { listTags, setTransactionTags, TagChangeError } from '../storage/tags';
import { loadGuesses, pickCategory } from '../storage/picker';
import type { MonarchyDb } from '../storage/schema';
import { getTransaction, listTransactions } from '../storage/transactions';
import { addUsage } from '../storage/usage';
import { CategoryPicker } from './CategoryPicker';
import { formatDate } from './format';
import { NewSubcategorySheet } from './NewSubcategorySheet';
import { moreOrLess } from './Paychecks';
import { PayRows } from './PaycheckSetup';
import { RuleSheet } from './RuleSheet';
import { describeCriteria } from './ruleText';
import { Sheet } from './Sheet';
import { TagPicker, tagNames } from './TagPicker';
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
 * A pick saves straight away and comes back here, as tags do; the sheet stays open until
 * closed. After categorizing by hand, every time, a card under it: "Make a rule from this?"
 */
type Step =
  | { kind: 'file' }
  | { kind: 'pick' }
  | { kind: 'tags' }
  | { kind: 'new'; offer: NewSubcategoryOffer }
  | { kind: 'rule'; offer: RuleOffer };

interface RuleOffer {
  subcategoryId: Id;
  suggestion: RuleCriteria;
}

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
  // Its category and tags as saved while the sheet is open. Both save at once, so the list
  // under the sheet needs a reload on close.
  const [merchant, setMerchant] = useState(t.merchant);
  const [subcategoryId, setSubcategoryId] = useState<Id | null>(t.subcategoryId);
  const [picked, setPicked] = useState(false);
  const [ruleOffer, setRuleOffer] = useState<RuleOffer | null>(null);
  const [tagIds, setTagIds] = useState<readonly Id[]>(t.tagIds);
  const [changed, setChanged] = useState(false);
  const loadedTags = useAsync(() => listTags(db, household.id), [db, household.id]);
  const [madeTags, setMadeTags] = useState<Tag[] | null>(null);
  const tags = madeTags ?? (loadedTags.status === 'ready' ? loadedTags.value : []);
  const closeSheet = () => {
    onClose(changed);
  };

  const retag = async (next: Id[], all: Tag[]) => {
    const before = tagIds;
    setTagIds(next);
    setMadeTags(all);
    setError(null);
    try {
      await setTransactionTags(db, household.id, t.id, next);
      setChanged(true);
    } catch (e) {
      setTagIds(before);
      if (!(e instanceof TagChangeError)) console.error(e);
      setError(
        e instanceof TagChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setStep({ kind: 'file' });
    }
  };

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
    const sub = subcategoryId ?? first?.id;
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
      setSubcategoryId(choice);
      setPicked(true);
      setChanged(true);
      const entry = current.find((e) => e.subcategories.some((s) => s.id === choice));
      if (choice === null || !entry) {
        setRuleOffer(null);
      } else {
        setRuleOffer({ subcategoryId: choice, suggestion: suggestRule(t, entry.category.kind) });
        record({ 'rulePrompt.shown': 1 });
      }
    } catch (e) {
      if (!(e instanceof CategoryChangeError)) console.error(e);
      setError(
        e instanceof CategoryChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
    } finally {
      setStep({ kind: 'file' });
      setBusy(false);
    }
  };

  // Back from a saved rule, which may have renamed or tagged this one, and others.
  const ruleSaved = async () => {
    setRuleOffer(null);
    setChanged(true);
    try {
      const now = await getTransaction(db, household.id, t.id);
      if (!now) return;
      setMerchant(now.merchant);
      setSubcategoryId(now.subcategoryId);
      setTagIds(now.tagIds);
    } catch (e) {
      console.error(e);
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
          draft: { ...step.offer.suggestion, subcategoryId: step.offer.subcategoryId },
          amount: minor(Math.abs(t.amount)),
        }}
        onClose={(saved) => {
          setStep({ kind: 'file' });
          if (saved) void ruleSaved();
        }}
      />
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

  if (step.kind === 'tags') {
    return (
      <TagPicker
        db={db}
        household={household}
        tags={tags}
        picked={tagIds}
        onChange={(next, all) => void retag(next, all)}
        onDone={() => {
          setStep({ kind: 'file' });
        }}
      />
    );
  }

  if (step.kind === 'pick') {
    return (
      <CategoryPicker
        tree={tree}
        current={subcategoryId}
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

  const nameOf = (id: Id | null) =>
    tree.flatMap((e) => e.subcategories).find((s) => s.id === id)?.name ?? 'Uncategorized';
  const currentName = nameOf(subcategoryId);
  // Guesses help with the first pick; after one, the rule offer takes their place.
  const suggested = guesses.status === 'ready' && !picked ? guesses.value : [];

  return (
    <Sheet title={merchant} onClose={closeSheet}>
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
      {ruleOffer && (
        <section className="card" aria-label="Make a rule from this?">
          <p>
            <strong>Make a rule from this?</strong>
          </p>
          <p className="muted small">
            {describeCriteria(ruleOffer.suggestion, household.currency)} →{' '}
            {nameOf(ruleOffer.subcategoryId)}
          </p>
          <button
            type="button"
            onClick={() => {
              record({ 'rulePrompt.accepted': 1 });
              setStep({ kind: 'rule', offer: ruleOffer });
            }}
          >
            Make a rule
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setRuleOffer(null);
            }}
          >
            Not now
          </button>
        </section>
      )}
      <button
        type="button"
        className="field-button"
        aria-label={`Tags: ${tagNames(tags, tagIds)}`}
        disabled={loadedTags.status !== 'ready'}
        onClick={() => {
          setStep({ kind: 'tags' });
        }}
      >
        <span className="muted small">Tags</span>
        <span className="field-button-value">
          {tagNames(tags, tagIds)}
          <span aria-hidden="true"> ›</span>
        </span>
      </button>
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
                    closeSheet();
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
              closeSheet();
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
      <button type="button" className="secondary" onClick={closeSheet}>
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
