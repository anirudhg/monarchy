import { useState } from 'react';
import type { Household, Id, Tag } from '../domain/model';
import { sortTags, tidyTagName } from '../domain/tags';
import type { MonarchyDb } from '../storage/schema';
import { createTag, TagChangeError } from '../storage/tags';
import { Sheet } from './Sheet';

/**
 * Choosing tags: tick any number, or type a new one to make and tick it (decision 0031).
 * Each tick goes to the caller at once; Done goes back. For several transactions, a tag only
 * some have shows a dash, and ticking it gives it to all.
 */
export function TagPicker({
  db,
  household,
  tags,
  picked,
  mixed = [],
  onChange,
  onDone,
}: {
  db: MonarchyDb;
  household: Household;
  tags: readonly Tag[];
  picked: readonly Id[];
  /** For several transactions: tags only some of them have, shown with a dash. */
  mixed?: readonly Id[];
  /** The ticked tags, in the order ticked, and every tag (with any just made). */
  onChange: (picked: Id[], tags: Tag[]) => void;
  onDone: () => void;
}) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const typed = tidyTagName(query);
  const needle = typed.toLowerCase();
  const shown = tags.filter((t) => t.name.toLowerCase().includes(needle));
  const exact = tags.some((t) => t.name.toLowerCase() === needle);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const tag = await createTag(db, household.id, typed);
      onChange([...picked, tag.id], sortTags([...tags, tag]));
      setQuery('');
    } catch (e) {
      if (!(e instanceof TagChangeError)) console.error(e);
      setError(
        e instanceof TagChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Tags" onClose={onDone}>
      <div className="picker-head">
        <input
          type="search"
          aria-label="Search tags"
          placeholder="Search or add, like Kids"
          autoComplete="off"
          enterKeyHint="done"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setError(null);
          }}
        />
        <button type="button" className="secondary" onClick={onDone}>
          Done
        </button>
      </div>
      {typed !== '' && !exact && (
        <button
          type="button"
          className="secondary picker-new"
          disabled={busy}
          onClick={() => void make()}
        >
          + New tag “{typed}”
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <ul className="plain-list picker-list" aria-label="Tags">
        {shown.map((t) => (
          <li key={t.id}>
            <label className="toggle">
              <input
                type="checkbox"
                checked={picked.includes(t.id)}
                ref={(box) => {
                  // A dash: there's no attribute for it, only the property.
                  if (box) box.indeterminate = !picked.includes(t.id) && mixed.includes(t.id);
                }}
                onChange={(event) => {
                  onChange(
                    event.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id),
                    [...tags],
                  );
                }}
              />
              {t.name}
            </label>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** The tags' names in the household's order, or None. */
export function tagNames(tags: readonly Tag[], ids: readonly Id[]): string {
  const names = tags.filter((t) => ids.includes(t.id)).map((t) => t.name);
  return names.length === 0 ? 'None' : names.join(', ');
}
