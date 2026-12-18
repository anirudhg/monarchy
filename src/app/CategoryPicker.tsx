import { useMemo, useRef, useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Id } from '../domain/model';
import {
  newSubcategoryOffer,
  searchSubcategories,
  type NewSubcategoryOffer,
  type PickSource,
} from '../domain/picker';
import { Sheet } from './Sheet';

/**
 * Choosing a sub-category: search on the phone at the top, the full list below, grouped
 * by category. Picking saves straight away (the caller does it). Nothing typed is kept.
 */
export function CategoryPicker({
  tree,
  current,
  onPick,
  onNew,
  onBack,
  noneLabel = 'Uncategorized',
}: {
  tree: readonly CategoryTree[];
  /** Marked in the list; undefined marks none (several transactions, filed apart). */
  current: Id | null | undefined;
  onPick: (subcategoryId: Id | null, source: PickSource) => void;
  /** "+ New sub-category" from the search: make it, then file under it. Not offered without it. */
  onNew?: (offer: NewSubcategoryOffer) => void;
  /** `searched`: something was typed, then nothing picked. */
  onBack: (searched: boolean) => void;
  /** The choice for no category: a rule's is "Don’t categorize". */
  noneLabel?: string;
}) {
  const [query, setQuery] = useState('');
  // Whether anything was typed, even if cleared again: a pick from the list then means search missed.
  const searched = useRef(false);
  const results = useMemo(() => searchSubcategories(query, tree), [query, tree]);
  const offer = useMemo(() => newSubcategoryOffer(query, tree), [query, tree]);
  const groups = tree
    .filter(({ category }) => !category.archived)
    .map(({ category, subcategories }) => ({
      category,
      subcategories: subcategories.filter((s) => !s.archived),
    }))
    .filter((group) => group.subcategories.length > 0);

  const back = () => {
    onBack(searched.current);
  };
  const fromList = (id: Id | null) => {
    onPick(id, { from: 'list', searched: searched.current });
  };

  return (
    <Sheet title="Category" onClose={back}>
      <div className="picker-head">
        <input
          type="search"
          aria-label="Search categories"
          placeholder="Search, like daycare or Lyft"
          autoComplete="off"
          enterKeyHint="search"
          data-autofocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (event.target.value.trim() !== '') searched.current = true;
          }}
        />
        <button type="button" className="secondary" onClick={back}>
          Back
        </button>
      </div>

      {query.trim() !== '' &&
        (results.length > 0 ? (
          <ul className="plain-list picker-list" aria-label="Results">
            {results.map((option, i) => (
              <li key={option.id}>
                <button
                  type="button"
                  className="picker-option"
                  aria-current={option.id === current ? 'true' : undefined}
                  onClick={() => {
                    onPick(option.id, { from: 'search', rank: i + 1 });
                  }}
                >
                  <span>{option.name}</span>{' '}
                  <span className="muted small">{option.categoryName}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No matches. Pick from the list below.</p>
        ))}
      {offer && onNew && (
        <button
          type="button"
          className="secondary picker-new"
          onClick={() => {
            onNew(offer);
          }}
        >
          + New sub-category “{offer.name}”
        </button>
      )}
      {query.trim() !== '' && <h3 className="section-title picker-all">All categories</h3>}

      {groups.map(({ category, subcategories }) => (
        <section key={category.id} aria-label={category.name}>
          <h3 className="section-title">{category.name}</h3>
          <ul className="plain-list picker-list">
            {subcategories.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="picker-option"
                  aria-current={s.id === current ? 'true' : undefined}
                  onClick={() => {
                    fromList(s.id);
                  }}
                >
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ul className="plain-list picker-list">
        <li>
          <button
            type="button"
            className="picker-option"
            aria-current={current === null ? 'true' : undefined}
            onClick={() => {
              // Already uncategorized: nothing to change.
              if (current === null) back();
              else fromList(null);
            }}
          >
            {noneLabel}
          </button>
        </li>
      </ul>
    </Sheet>
  );
}
