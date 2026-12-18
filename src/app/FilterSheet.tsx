import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Id, IsoDate, Tag } from '../domain/model';
import {
  applyFilter,
  datePreset,
  type DatePreset,
  type FilterTarget,
  type TransactionFilter,
} from '../domain/transactionFilter';
import { describeDates, summarizePicks } from './filterText';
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
  tags,
  transactions,
  filter,
  today,
  showDates = true,
  onApply,
  onClose,
}: {
  tree: readonly CategoryTree[];
  accounts: readonly { id: Id; name: string }[];
  tags: readonly Tag[];
  transactions: readonly FilterTarget[];
  filter: TransactionFilter;
  today: IsoDate;
  /** Reports pick their dates outside the sheet, so they leave this section out. */
  showDates?: boolean;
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
  const [openCategories, setOpenCategories] = useState<ReadonlySet<Id>>(new Set());
  const known = new Set(tags.map((t) => t.id));
  const [onlyTags, setOnlyTags] = useState<readonly Id[]>(
    filter.onlyTags.filter((id) => known.has(id)),
  );
  const [leaveOutTags, setLeaveOutTags] = useState<readonly Id[]>(
    filter.leaveOutTags.filter((id) => known.has(id)),
  );

  const draft: TransactionFilter = {
    subcategories: allCategories.every((id) => picked.has(id)) ? null : [...picked],
    accounts: allAccounts.every((id) => pickedAccounts.has(id)) ? null : [...pickedAccounts],
    from: from === '' ? null : from,
    to: to === '' ? null : to,
    onlyTags,
    leaveOutTags,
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

  const pickedNames = [
    ...groups.flatMap((g) => g.subcategories.filter((s) => picked.has(s.id)).map((s) => s.name)),
    ...(picked.has(null) ? ['Uncategorized'] : []),
  ];
  const pickedAccountNames = accounts.filter((a) => pickedAccounts.has(a.id)).map((a) => a.name);

  return (
    <Sheet title="Filter" onClose={onClose}>
      {showDates && (
        <>
          <FilterSection title="Dates" summary={describeDates(draft.from, draft.to) ?? 'Any'}>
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
          </FilterSection>
          {reversed && (
            <p className="form-error" role="alert">
              The start date is after the end date.
            </p>
          )}
        </>
      )}

      {accounts.length > 1 && (
        <FilterSection
          title="Accounts"
          summary={summarizePicks(pickedAccountNames, accounts.length)}
          onAll={() => {
            setPickedAccounts(new Set(allAccounts));
          }}
          onNone={() => {
            setPickedAccounts(new Set());
          }}
        >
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
        </FilterSection>
      )}

      <FilterSection
        title="Categories"
        summary={summarizePicks(pickedNames, allCategories.length)}
        onAll={() => {
          setPicked(new Set(allCategories));
        }}
        onNone={() => {
          setPicked(new Set());
        }}
      >
        {groups.map(({ category, subcategories }) => {
          const ids = subcategories.map((s) => s.id);
          const ticked = ids.filter((id) => picked.has(id)).length;
          const open = openCategories.has(category.id);
          return (
            <div key={category.id} className="filter-group">
              <div className="filter-category-row">
                <GroupCheckbox
                  label={category.name}
                  checked={ticked === ids.length}
                  mixed={ticked > 0 && ticked < ids.length}
                  onChange={(on) => {
                    toggle(ids, on);
                  }}
                />
                {ticked > 0 && ticked < ids.length && (
                  <span className="muted small">
                    {ticked} of {ids.length}
                  </span>
                )}
                <button
                  type="button"
                  className="filter-expand"
                  aria-label={`Sub-categories of ${category.name}`}
                  aria-expanded={open}
                  onClick={() => {
                    const next = new Set(openCategories);
                    if (open) next.delete(category.id);
                    else next.add(category.id);
                    setOpenCategories(next);
                  }}
                />
              </div>
              {open &&
                subcategories.map((s) => (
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
            </div>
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
      </FilterSection>

      <TagSection
        title="Only with (tags)"
        none="Any"
        tags={tags}
        picked={onlyTags}
        onChange={setOnlyTags}
      />
      <TagSection
        title="Leave out (tags)"
        none="Nothing"
        tags={tags}
        picked={leaveOutTags}
        onChange={setLeaveOutTags}
      />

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
            setOnlyTags([]);
            setLeaveOutTags([]);
          }}
        >
          Clear all
        </button>
      </div>
    </Sheet>
  );
}

/** Tags to keep only, or to leave out: any ticked tag counts. */
function TagSection({
  title,
  none,
  tags,
  picked,
  onChange,
}: {
  title: string;
  /** The summary with nothing ticked. */
  none: string;
  tags: readonly Tag[];
  picked: readonly Id[];
  onChange: (picked: readonly Id[]) => void;
}) {
  const names = tags.filter((t) => picked.includes(t.id)).map((t) => t.name);
  const summary =
    names.length === 0
      ? none
      : names.length <= 2
        ? names.join(', ')
        : `${String(names.length)} tags`;
  return (
    <FilterSection title={title} summary={summary}>
      {tags.map((t) => (
        <label key={t.id} className="toggle">
          <input
            type="checkbox"
            checked={picked.includes(t.id)}
            onChange={(event) => {
              onChange(
                event.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id),
              );
            }}
          />
          {t.name}
        </label>
      ))}
    </FilterSection>
  );
}

/**
 * One part of the filter: a row that opens and closes it, saying what's ticked, so the
 * whole filter fits on one screen. [All] and [None] show inside when given.
 */
function FilterSection({
  title,
  summary,
  onAll,
  onNone,
  children,
}: {
  title: string;
  summary: string;
  onAll?: () => void;
  onNone?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <section className="filter-section">
      <button
        type="button"
        className="filter-section-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="filter-section-title">{title}</span>{' '}
        <span className="filter-section-summary">{summary}</span>
      </button>
      {open && (
        <div id={panelId} role="group" aria-label={title} className="filter-section-body">
          {onAll && onNone && (
            <div className="filter-all-none">
              <button type="button" className="link-button" onClick={onAll}>
                All
              </button>
              <button type="button" className="link-button" onClick={onNone}>
                None
              </button>
            </div>
          )}
          {children}
        </div>
      )}
    </section>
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
