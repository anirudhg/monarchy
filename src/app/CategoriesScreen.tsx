import { useEffect, useState } from 'react';
import type { Household } from '../domain/model';
import { listCategoryTree, type CategoryTree } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';

const KIND_NOTE = {
  income: 'Counts as income',
  transfer: 'Not income or spending',
  expense: null,
} as const;

export function CategoriesScreen({ db, household }: { db: MonarchyDb; household: Household }) {
  const [tree, setTree] = useState<CategoryTree[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listCategoryTree(db, household.id).then((result) => {
      if (!cancelled) setTree(result);
    });
    return () => {
      cancelled = true;
    };
  }, [db, household.id]);

  if (!tree) return null;

  return (
    <section aria-labelledby="categories-title">
      <h1 id="categories-title">Categories</h1>
      <p className="muted">Tap a category to see its sub-categories.</p>
      <ul className="category-list">
        {tree.map(({ category, subcategories }) => (
          <li key={category.id}>
            <details>
              <summary>
                <span>{category.name}</span>
                <span className="muted count">{subcategories.length}</span>
              </summary>
              {KIND_NOTE[category.kind] && <p className="muted kind">{KIND_NOTE[category.kind]}</p>}
              <ul>
                {subcategories.map((sub) => (
                  <li key={sub.id}>{sub.name}</li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
