import { useEffect, useRef, useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Id, IsoDate } from '../domain/model';
import {
  applyFilter,
  datePreset,
  type DatePreset,
  type FilterTarget,
  type TransactionFilter,
} from '../domain/transactionFilter';
import { Sheet } from './Sheet';

const PRESETS: readonly (readonly [DatePreset, string])[] = [
  ['thisMonth', 'This month'],
  ['lastMonth', 'Last month'],
  ['thisYear', 'This year'],
];

/**
 * Filter the transactions list by dates, categories and accounts. Everything starts ticked;
 * changes are a draft until "Show N transactions".
 */
export function FilterSheet({
  tree,
  accounts,
  transactions,
  filter,
  today,
  onApply,
  onClose,
}: {
  tree: readonly CategoryTree[];
  accounts: readonly { id: Id; name: string }[];
  transactions: readonly FilterTarget[];
  filter: TransactionFilter;
  today: IsoDate;
  onApply: (filter: TransactionFilter) => void;
  onClose: () => void;
}) {
  const groups = tree
    .filter(({ category }) => !category.archived)
    .map(({ category, subcategories }) => ({
      category,
      subcategories: subcategories.filter((s) => !s.archived),
    }))
    .filter((group) => group.subcategories.length > 0);
  // Every option, so "all ticked" can be told apart from a choice. null is uncategorized.
  const allCategories: (Id | null)[] = [
    ...groups.flatMap((g) => g.subcategories.map((s) => s.id)),
    null,
  ];
  const allAccounts = accounts.map((a) => a.id);

  const [picked, setPicked] = useState<ReadonlySet<Id | null>>(
    new Set(filter.subcategories ?? allCategories),
  );
  const [pickedAccounts, setPickedAccounts] = useState<ReadonlySet<Id>>(
    new Set(filter.accounts ?? allAccounts),
  );
  const [from, setFrom] = useState(filter.from ?? '');
  const [to, setTo] = useState(filter.to ?? '');

  const draft: TransactionFilter = {
    subcategories: allCategories.every((id) => picked.has(id)) ? null : [...picked],
    accounts: allAccounts.every((id) => pickedAccounts.has(id)) ? null : [...pickedAccounts],
    from: from === '' ? null : from,
    to: to === '' ? null : to,
  };
  const reversed = draft.from !== null && draft.to !== null && draft.from > draft.to;
  const count = reversed ? 0 : applyFilter(transactions, draft).length;
  const toggle = (ids: readonly (Id | null)[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setPicked(next);
  };

  return (
    <Sheet title="Filter" onClose={onClose}>
      <h3 className="section-title">Dates</h3>
      <div className="preset-row">
        {PRESETS.map(([preset, label]) => (
          <button
            key={preset}
            type="button"
            className="secondary"
            onClick={() => {
              const range = datePreset(preset, today);
              setFrom(range.from);
              setTo(range.to);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="field-row">
        <label className="field">
          <span className="muted small">From</span>
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span className="muted small">To</span>
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </label>
      </div>
      {reversed && (
        <p className="form-error" role="alert">
          The start date is after the end date.
        </p>
      )}

      <div className="section-head">
        <h3 className="section-title">Categories</h3>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setPicked(new Set(allCategories));
          }}
        >
          All
        </button>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setPicked(new Set());
          }}
        >
          None
        </button>
      </div>
      {groups.map(({ category, subcategories }) => {
        const ids = subcategories.map((s) => s.id);
        const ticked = ids.filter((id) => picked.has(id)).length;
        return (
          <fieldset key={category.id} className="filter-group">
            <GroupCheckbox
              label={category.name}
              checked={ticked === ids.length}
              mixed={ticked > 0 && ticked < ids.length}
              onChange={(on) => {
                toggle(ids, on);
              }}
            />
            {subcategories.map((s) => (
              <label key={s.id} className="toggle filter-sub">
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={(event) => {
                    toggle([s.id], event.target.checked);
                  }}
                />
                {s.name}
              </label>
            ))}
          </fieldset>
        );
      })}
      <label className="toggle filter-uncategorized">
        <input
          type="checkbox"
          checked={picked.has(null)}
          onChange={(event) => {
            toggle([null], event.target.checked);
          }}
        />
        Uncategorized
      </label>

      {accounts.length > 1 && (
        <>
          <h3 className="section-title">Accounts</h3>
          {accounts.map((a) => (
            <label key={a.id} className="toggle">
              <input
                type="checkbox"
                checked={pickedAccounts.has(a.id)}
                onChange={(event) => {
                  const next = new Set(pickedAccounts);
                  if (event.target.checked) next.add(a.id);
                  else next.delete(a.id);
                  setPickedAccounts(next);
                }}
              />
              {a.name}
            </label>
          ))}
        </>
      )}

      <div className="sheet-actions">
        <button
          type="button"
          disabled={reversed}
          onClick={() => {
            onApply(draft);
          }}
        >
          Show {count.toLocaleString()} {count === 1 ? 'transaction' : 'transactions'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setPicked(new Set(allCategories));
            setPickedAccounts(new Set(allAccounts));
            setFrom('');
            setTo('');
          }}
        >
          Clear all
        </button>
      </div>
    </Sheet>
  );
}

/** A category's checkbox: ticks all its sub-categories; shows a dash when only some are. */
function GroupCheckbox({
  label,
  checked,
  mixed,
  onChange,
}: {
  label: string;
  checked: boolean;
  mixed: boolean;
  onChange: (on: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="toggle filter-category">
      <input
        ref={input}
        type="checkbox"
        checked={checked}
        aria-checked={mixed ? 'mixed' : checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {label}
    </label>
  );
}
