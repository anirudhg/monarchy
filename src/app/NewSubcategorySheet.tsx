import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Subcategory } from '../domain/model';
import type { NewSubcategoryOffer } from '../domain/picker';
import { CategoryChangeError, createSubcategory } from '../storage/categories';
import type { MonarchyDb } from '../storage/schema';
import { Sheet } from './Sheet';

/**
 * A sub-category made from a picker search: the name typed, and a category guessed
 * from the search. Saving makes it; the caller then files the transaction under it.
 */
export function NewSubcategorySheet({
  db,
  household,
  tree,
  offer,
  onSaved,
  onBack,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  offer: NewSubcategoryOffer;
  onSaved: (subcategory: Subcategory) => void;
  onBack: () => void;
}) {
  const [name, setName] = useState(offer.name);
  const [categoryId, setCategoryId] = useState<string>(offer.categoryId ?? ''); // '' until a category is chosen;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = tree.map((e) => e.category).filter((c) => !c.archived);

  const save = async () => {
    if (categoryId === '') {
      setError('Choose a category.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await createSubcategory(db, { householdId: household.id, categoryId, name }));
    } catch (e) {
      if (!(e instanceof CategoryChangeError)) console.error(e);
      setError(
        e instanceof CategoryChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setBusy(false);
    }
  };

  return (
    <Sheet title="New sub-category" onClose={onBack}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="field">
          <span className="muted small">Name</span>
          <input
            value={name}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span className="muted small">Category</span>
          <select
            value={categoryId}
            onChange={(event) => {
              setCategoryId(event.target.value);
            }}
          >
            {categoryId === '' && (
              <option value="" disabled>
                Choose a category
              </option>
            )}
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">This transaction is filed under it.</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          Save
        </button>
        <button type="button" className="secondary" onClick={onBack}>
          Back
        </button>
      </form>
    </Sheet>
  );
}
