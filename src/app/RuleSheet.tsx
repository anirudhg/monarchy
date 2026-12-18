import { useState, type SyntheticEvent } from 'react';
import { amountCondition, amountRange, type AmountCondition } from '../domain/amountCondition';
import type { CategoryTree } from '../domain/categories';
import type {
  Household,
  Id,
  Rule,
  RuleCriteria,
  RuleDirection,
  Tag,
  TextMatch,
} from '../domain/model';
import { abs, type Minor } from '../domain/money';
import {
  checkCriteria,
  defaultChoice,
  editChanges,
  newRuleChanges,
  offersAllButHandFiled,
  summarizeEdit,
  summarizeNewRule,
  tagsToAdd,
  type ApplyChoice,
  type Clash,
  type NewRuleSummary,
  type RuleEditSummary,
  type TagChange,
} from '../domain/rules';
import { usageForEdit, usageForNewRule, type UsageCounts } from '../domain/usage';
import { deleteRule, RuleChangeError, saveRule } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { listTags } from '../storage/tags';
import { listTransactions } from '../storage/transactions';
import { addUsage } from '../storage/usage';
import { AmountField } from './AmountField';
import { CategoryPicker } from './CategoryPicker';
import { describeCriteria, FIELD_LABEL, MATCH_LABEL } from './ruleText';
import { Sheet } from './Sheet';
import { TagPicker, tagNames } from './TagPicker';
import { useAsync } from './useAsync';

/** A rule being made: criteria, and the sub-category and tags if chosen yet. */
export type RuleDraft = RuleCriteria & { subcategoryId: Id | null; tagIds?: Id[] };

export type RuleTask =
  /** `amount`: the transaction's amount (by size), filled in when you open Amount. */
  { kind: 'new'; draft: RuleDraft; amount?: Minor } | { kind: 'edit'; rule: Rule };

type AmountKind = Exclude<AmountCondition['kind'], 'any'>;

/** The Money field's choices; '' is either. */
const DIRECTIONS: readonly (readonly [RuleDirection | '', string])[] = [
  ['', 'In or out'],
  ['in', 'In'],
  ['out', 'Out'],
];

const AMOUNT_LABEL: Record<AmountKind, string> = {
  is: 'is',
  between: 'between',
  moreThan: 'more than',
  lessThan: 'less than',
};

interface Props {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  /** Every rule in the household, to find clashes. */
  rules: readonly Rule[];
  task: RuleTask;
  /** `changed` is true when something was saved. */
  onClose: (changed: boolean) => void;
}

type Step =
  | { kind: 'form' }
  | { kind: 'tags' }
  | { kind: 'category' }
  | { kind: 'new-summary'; rule: Rule; summary: NewRuleSummary; tagging: TagChange[] }
  | { kind: 'edit-summary'; rule: Rule; summary: RuleEditSummary; tagging: TagChange[] }
  | { kind: 'confirm-delete' };

const FAILED = 'Something went wrong. Nothing was changed.';

/** The two amount boxes for a condition (the second is only for "between"). */
function amountsOf(c: AmountCondition, fill: Minor | undefined) {
  switch (c.kind) {
    case 'any':
      return [fill === undefined ? null : abs(fill), null] as const;
    case 'between':
      return [c.low, c.high] as const;
    case 'is':
    case 'moreThan':
    case 'lessThan':
      return [c.amount, null] as const;
  }
}

/** Create or edit a rule: the form, then a summary of what it would change. */
export function RuleSheet({ db, household, tree, rules, task, onClose }: Props) {
  const initial = task.kind === 'edit' ? task.rule : task.draft;
  const currency = household.currency;
  // New rules match the merchant. The engine can also match the bank's description,
  // which isn't offered for now (PLAN.md backlog); an older rule keeps its field.
  const field = initial.field;
  const [match, setMatch] = useState<TextMatch>(initial.match);
  const [text, setText] = useState(initial.text);
  const initialAmount = amountCondition(initial.minAmount, initial.maxAmount);
  const [initialFirst, initialSecond] = amountsOf(
    initialAmount,
    task.kind === 'new' ? task.amount : undefined,
  );
  // Amount is a section you open; open means the rule checks the amount.
  const [amountOn, setAmountOn] = useState(initialAmount.kind !== 'any');
  const [amountKind, setAmountKind] = useState<AmountKind>(
    initialAmount.kind === 'any' ? 'is' : initialAmount.kind,
  );
  const [first, setFirst] = useState<Minor | null>(initialFirst);
  const [second, setSecond] = useState<Minor | null>(initialSecond);
  const [direction, setDirection] = useState<RuleDirection | null>(initial.direction ?? null);
  const [fromDate, setFromDate] = useState(initial.fromDate ?? '');
  const [toDate, setToDate] = useState(initial.toDate ?? '');
  const [subcategoryId, setSubcategoryId] = useState<Id | null>(initial.subcategoryId);
  const [rename, setRename] = useState(task.kind === 'edit' ? (task.rule.rename ?? '') : '');
  const [tagIds, setTagIds] = useState<readonly Id[]>(initial.tagIds ?? []);
  const loadedTags = useAsync(() => listTags(db, household.id), [db, household.id]);
  const [madeTags, setMadeTags] = useState<Tag[] | null>(null);
  const tags = madeTags ?? (loadedTags.status === 'ready' ? loadedTags.value : []);
  const [addTags, setAddTags] = useState(true);
  const hasDates = initial.fromDate !== null || initial.toDate !== null;

  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [applyChoice, setApplyChoice] = useState<ApplyChoice>('all');
  const [move, setMove] = useState(true);
  const [refile, setRefile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const subName = (id: Id | null) => {
    for (const { subcategories } of tree) {
      const sub = subcategories.find((s) => s.id === id);
      if (sub) return sub.name;
    }
    return 'a deleted category';
  };
  const categoryText = subcategoryId === null ? 'Don’t categorize' : subName(subcategoryId);
  /** Where it files and what it tags: "Shopping · tags Kids". */
  const target = (rule: Pick<Rule, 'subcategoryId' | 'tagIds'>) =>
    [
      ...(rule.subcategoryId === null ? [] : [subName(rule.subcategoryId)]),
      ...(rule.tagIds?.length ? [`tags ${tagNames(tags, rule.tagIds)}`] : []),
    ].join(' · ');

  const fail = (e: unknown) => {
    if (!(e instanceof RuleChangeError)) console.error(e);
    setError(e instanceof RuleChangeError ? e.message : FAILED);
    setBusy(false);
  };

  const record = (counts: UsageCounts) => {
    // Counting is best effort: never let it block or undo a saved change.
    addUsage(db, household.id, counts).catch((e: unknown) => {
      console.error(e);
    });
  };

  /** The amount condition from the form, or what's wrong with it. */
  const readAmount = (): AmountCondition | string => {
    if (!amountOn) return { kind: 'any' };
    if (first === null) return 'Enter an amount.';
    if (amountKind !== 'between') return { kind: amountKind, amount: first };
    if (second === null) return 'Enter an amount.';
    return { kind: 'between', low: first, high: second };
  };

  const next = async (event: SyntheticEvent) => {
    event.preventDefault();
    setError(null);
    const amount = readAmount();
    if (typeof amount === 'string') {
      setError(amount);
      return;
    }
    const range = amountRange(amount);
    if (!range.ok) {
      setError(range.message);
      return;
    }
    const { minAmount, maxAmount } = range;
    const criteria: RuleCriteria = {
      field,
      match,
      text,
      minAmount,
      maxAmount,
      fromDate: fromDate || null,
      toDate: toDate || null,
      ...(direction && { direction }),
    };
    const problem = checkCriteria(criteria);
    if (problem) {
      setError(problem);
      return;
    }
    if (subcategoryId === null && tagIds.length === 0) {
      setError('Choose a category or a tag.');
      return;
    }
    setBusy(true);
    try {
      const transactions = await listTransactions(db, household.id);
      const rule: Rule = {
        ...criteria,
        id: task.kind === 'edit' ? task.rule.id : 'new-rule',
        householdId: household.id,
        subcategoryId,
        ...(tagIds.length > 0 && { tagIds: [...tagIds] }),
        ...(rename.trim() && { rename: rename.trim() }),
        savedAt: new Date().toISOString(),
      };
      const tagging = tagsToAdd(rule, transactions);
      setAddTags(true);
      const others = rules.filter((r) => r.id !== rule.id);
      if (task.kind === 'edit') {
        const summary = summarizeEdit(task.rule, rule, transactions, others);
        setStep({ kind: 'edit-summary', rule, summary, tagging });
        setApplyChoice(defaultChoice(summary.newlyMatch));
      } else {
        const summary = summarizeNewRule(rule, transactions, others);
        setStep({ kind: 'new-summary', rule, summary, tagging });
        setApplyChoice(defaultChoice(summary));
      }
      setBusy(false);
    } catch (e) {
      fail(e);
    }
  };

  const save = async (rule: Rule, changes: Parameters<typeof saveRule>[3], usage: UsageCounts) => {
    setBusy(true);
    setError(null);
    try {
      const input = {
        field: rule.field,
        match: rule.match,
        text: rule.text,
        minAmount: rule.minAmount,
        maxAmount: rule.maxAmount,
        fromDate: rule.fromDate,
        toDate: rule.toDate,
        ...(rule.direction && { direction: rule.direction }),
        subcategoryId: rule.subcategoryId,
        ...(rule.tagIds && { tagIds: rule.tagIds }),
        ...(rule.rename !== undefined && { rename: rule.rename }),
      };
      await saveRule(
        db,
        household.id,
        task.kind === 'edit' ? { ...input, id: task.rule.id } : input,
        changes,
      );
      record(usage);
      onClose(true);
    } catch (e) {
      fail(e);
    }
  };

  const remove = async () => {
    if (task.kind !== 'edit') return;
    setBusy(true);
    try {
      await deleteRule(db, household.id, task.rule.id);
      record({ 'rule.deleted': 1 });
      onClose(true);
    } catch (e) {
      fail(e);
    }
  };

  const close = () => {
    onClose(false);
  };
  const title = task.kind === 'edit' ? 'Edit rule' : 'New rule';
  const errorLine = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

  if (step.kind === 'confirm-delete') {
    return (
      <Sheet title="Delete this rule?" onClose={close}>
        <p>Transactions it categorized keep their category. New imports won’t use it.</p>
        {errorLine}
        <button type="button" disabled={busy} onClick={() => void remove()}>
          Delete rule
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setStep({ kind: 'form' });
          }}
        >
          Keep it
        </button>
      </Sheet>
    );
  }

  if (step.kind === 'category') {
    return (
      <CategoryPicker
        tree={tree}
        current={subcategoryId}
        noneLabel="Don’t categorize"
        onPick={(picked) => {
          setSubcategoryId(picked);
          setStep({ kind: 'form' });
        }}
        onBack={() => {
          setStep({ kind: 'form' });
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
        onChange={(next, all) => {
          setTagIds(next);
          setMadeTags(all);
        }}
        onDone={() => {
          setStep({ kind: 'form' });
        }}
      />
    );
  }

  if (step.kind === 'new-summary' || step.kind === 'edit-summary') {
    const subTarget = subName(step.rule.subcategoryId);
    const filing = step.rule.subcategoryId !== null;
    const tagging = step.tagging.length > 0 && (
      <TagChoices
        legend={
          filing
            ? 'Tags'
            : `${String(step.tagging.length)} past ${step.tagging.length === 1 ? 'transaction matches' : 'transactions match'}`
        }
        count={step.tagging.length}
        names={tagNames(tags, step.rule.tagIds ?? [])}
        value={addTags}
        onChange={setAddTags}
      />
    );
    const back = (
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setStep({ kind: 'form' });
        }}
      >
        Back
      </button>
    );
    let body;
    let onSave: () => void;
    if (step.kind === 'new-summary') {
      const { summary } = step;
      const total = summary.toMove.length + summary.handFiled.length;
      body = (
        <>
          {total === 0 && step.tagging.length === 0 && (
            <p>No past transactions need to change. New imports will use this rule.</p>
          )}
          {total > 0 && (
            <ApplyChoices
              legend={`${String(total)} past ${total === 1 ? 'transaction matches' : 'transactions match'}`}
              group={summary}
              target={subTarget}
              value={applyChoice}
              onChange={setApplyChoice}
            />
          )}
          {tagging}
        </>
      );
      onSave = () =>
        void save(
          step.rule,
          [...newRuleChanges(step.rule, summary, applyChoice), ...(addTags ? step.tagging : [])],
          usageForNewRule(summary, applyChoice),
        );
    } else {
      const { summary } = step;
      const newly = summary.newlyMatch.toMove.length + summary.newlyMatch.handFiled.length;
      const nothing =
        summary.moving.length + summary.noLongerMatch.length + newly + step.tagging.length === 0;
      body = (
        <>
          {nothing && <p>No past transactions need to change.</p>}
          {summary.moving.length > 0 && (
            <fieldset className="choices">
              <legend>{count(summary.moving.length, 'categorized by this rule')}</legend>
              <Radio
                checked={move}
                onChange={() => {
                  setMove(true);
                }}
                label={`Move to ${subTarget}`}
              />
              <Radio
                checked={!move}
                onChange={() => {
                  setMove(false);
                }}
                label="Leave them"
              />
            </fieldset>
          )}
          {summary.noLongerMatch.length > 0 && (
            <fieldset className="choices">
              <legend>
                {count(summary.noLongerMatch.length, 'categorized by this rule')}{' '}
                {summary.noLongerMatch.length === 1 ? 'no longer matches' : 'no longer match'}
              </legend>
              <Radio
                checked={!refile}
                onChange={() => {
                  setRefile(false);
                }}
                label="Keep their category"
              />
              <Radio
                checked={refile}
                onChange={() => {
                  setRefile(true);
                }}
                label="Recategorize with your other rules (or uncategorized)"
              />
            </fieldset>
          )}
          {newly > 0 && (
            <ApplyChoices
              legend={`${String(newly)} more ${newly === 1 ? 'transaction matches' : 'transactions match'} now`}
              group={summary.newlyMatch}
              target={subTarget}
              value={applyChoice}
              onChange={setApplyChoice}
            />
          )}
          {tagging}
        </>
      );
      const choices = { move, refile, newlyMatch: applyChoice };
      onSave = () =>
        void save(
          step.rule,
          [...editChanges(step.rule, summary, choices), ...(addTags ? step.tagging : [])],
          usageForEdit(summary, choices),
        );
    }
    return (
      <Sheet title={title} onClose={close}>
        <p className="muted small">
          {describeCriteria(step.rule, currency)} → {target(step.rule)}
        </p>
        {body}
        <Clashes clashes={step.summary.clashes} subName={subName} currency={currency} />
        {errorLine}
        <button type="button" disabled={busy} onClick={onSave}>
          Save rule
        </button>
        {back}
      </Sheet>
    );
  }

  return (
    <Sheet title={title} onClose={close}>
      <form onSubmit={(e) => void next(e)}>
        <div className="field-row rule-text-row">
          <label className="field">
            <span className="muted small">{FIELD_LABEL[field]}</span>
            <select
              value={match}
              onChange={(e) => {
                // The options are exactly the TextMatch values.
                setMatch(e.target.value as TextMatch);
              }}
            >
              {Object.entries(MATCH_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="muted small">Text</span>
            <input
              value={text}
              autoComplete="off"
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          <span className="muted small">Money</span>
          <select
            value={direction ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              setDirection(value === 'in' || value === 'out' ? value : null);
            }}
          >
            {DIRECTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <details
          className="rule-ranges"
          open={amountOn}
          onToggle={(e) => {
            setAmountOn(e.currentTarget.open);
          }}
        >
          <summary>Amount</summary>
          <div className="amount-row">
            <select
              aria-label="Amount"
              value={amountKind}
              onChange={(e) => {
                // The options are exactly the AmountKind values.
                setAmountKind(e.target.value as AmountKind);
              }}
            >
              {Object.entries(AMOUNT_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <AmountField
              aria-label={amountKind === 'between' ? 'From' : 'Value'}
              value={first}
              currency={currency}
              onChange={setFirst}
            />
          </div>
          {amountKind === 'between' && (
            <label className="amount-row">
              <span className="amount-and">and</span>
              <AmountField
                aria-label="To"
                value={second}
                currency={currency}
                onChange={setSecond}
              />
            </label>
          )}
        </details>
        <details className="rule-ranges" open={hasDates}>
          <summary>Dates</summary>
          <div className="field-row">
            <label className="field">
              <span className="muted small">From date</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span className="muted small">To date</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                }}
              />
            </label>
          </div>
        </details>
        <button
          type="button"
          className="field-button"
          aria-label={`Categorize as: ${categoryText}`}
          onClick={() => {
            setStep({ kind: 'category' });
          }}
        >
          <span className="muted small">Categorize as</span>
          <span className="field-button-value">
            {categoryText}
            <span aria-hidden="true"> ›</span>
          </span>
        </button>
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
        <label className="field">
          <span className="muted small">Rename to</span>
          <input
            value={rename}
            autoComplete="off"
            onChange={(e) => {
              setRename(e.target.value);
            }}
          />
        </label>
        {errorLine}
        <button type="submit" disabled={busy}>
          Next
        </button>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
        {task.kind === 'edit' && (
          <button
            type="button"
            className="link-button danger"
            onClick={() => {
              setError(null);
              setStep({ kind: 'confirm-delete' });
            }}
          >
            Delete rule…
          </button>
        )}
      </form>
    </Sheet>
  );
}

function count(n: number, what: string): string {
  return `${String(n)} ${n === 1 ? 'transaction' : 'transactions'} ${what}`;
}

function Radio({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <label className="toggle">
      <input type="radio" checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}

/** All, all but hand-filed (only when some were), or none. */
function ApplyChoices({
  legend,
  group,
  target,
  value,
  onChange,
}: {
  legend: string;
  group: { toMove: Id[]; handFiled: Id[] };
  target: string;
  value: ApplyChoice;
  onChange: (choice: ApplyChoice) => void;
}) {
  const total = group.toMove.length + group.handFiled.length;
  const hand = group.handFiled.length;
  return (
    <fieldset className="choices">
      <legend>
        {legend}
        {hand > 0 && (
          <>
            . <span className="muted">You categorized {String(hand)} of them by hand.</span>
          </>
        )}
      </legend>
      <Radio
        checked={value === 'all'}
        onChange={() => {
          onChange('all');
        }}
        label={
          total === 1
            ? `Categorize it as ${target}`
            : `Categorize all ${String(total)} as ${target}`
        }
      />
      {offersAllButHandFiled(group) && (
        <Radio
          checked={value === 'allButHandFiled'}
          onChange={() => {
            onChange('allButHandFiled');
          }}
          label={`All but the ${String(hand)} you categorized`}
        />
      )}
      <Radio
        checked={value === 'none'}
        onChange={() => {
          onChange('none');
        }}
        label="Leave past transactions as they are"
      />
    </fieldset>
  );
}

/** Add the rule's tags to past matches that lack them, or leave their tags. */
function TagChoices({
  legend,
  count: n,
  names,
  value,
  onChange,
}: {
  legend: string;
  count: number;
  names: string;
  value: boolean;
  onChange: (add: boolean) => void;
}) {
  return (
    <fieldset className="choices">
      <legend>{legend}</legend>
      <Radio
        checked={value}
        onChange={() => {
          onChange(true);
        }}
        label={n === 1 ? `Add ${names} to it` : `Add ${names} to all ${String(n)}`}
      />
      <Radio
        checked={!value}
        onChange={() => {
          onChange(false);
        }}
        label="Leave their tags"
      />
    </fieldset>
  );
}

function Clashes({
  clashes,
  subName,
  currency,
}: {
  clashes: readonly Clash[];
  subName: (id: Id | null) => string;
  currency: string;
}) {
  if (clashes.length === 0) return null;
  return (
    <div className="card notice" role="note">
      {clashes.map(({ rule, count: n }) => (
        <p key={rule.id}>
          {n === 1 ? '1 of these also matches' : `${String(n)} of these also match`} your rule “
          {describeCriteria(rule, currency)} → {subName(rule.subcategoryId)}”.
        </p>
      ))}
      <p className="small">This rule is newer, so it wins for them.</p>
    </div>
  );
}
