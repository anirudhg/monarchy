import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { CategoryKind, Household, Id } from '../domain/model';
import { listCategoryTree } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';
import { CategorySheet, type CategoryTask } from './CategorySheet';
import { RulesScreen } from './RulesScreen';
import { useAsync } from './useAsync';

const KIND_NOTE: Record<CategoryKind, string | null> = {
  income: 'Counts as income',
  saving: 'Counts as saving',
  transfer: 'Not income, spending or saving',
  expense: null,
};

export function CategoriesScreen({ db, household }: { db: MonarchyDb; household: Household }) {
  const [version, setVersion] = useState(0);
  const [task, setTask] = useState<CategoryTask | null>(null);
  const [showRules, setShowRules] = useState(false);
  const tree = useAsync(() => listCategoryTree(db, household.id), [db, household.id, version], {
    keepPrevious: true,
  });

  if (tree.status === 'error') {
    return (
      <section role="alert">
        <h1>Categories</h1>
        <p>Couldn’t load categories. Try reopening the app.</p>
      </section>
    );
  }
  if (tree.status !== 'ready') return null;
  if (showRules) {
    return (
      <RulesScreen
        db={db}
        household={household}
        tree={tree.value}
        onBack={() => {
          setShowRules(false);
        }}
      />
    );
  }

  const active = tree.value.filter((t) => !t.category.archived);
  const archived = archivedItems(tree.value);

  return (
    <section aria-labelledby="categories-title">
      <h1 id="categories-title">Categories</h1>
      <p className="muted">Tap a category to open it, and a name to change it.</p>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setShowRules(true);
        }}
      >
        Rules
      </button>
      <ul className="category-list">
        {active.map(({ category, subcategories }) => {
          const shown = subcategories.filter((s) => !s.archived);
          return (
            <li key={category.id}>
              <details>
                <summary>
                  <span>{category.name}</span>
                  <span className="muted count">{shown.length}</span>
                </summary>
                {KIND_NOTE[category.kind] && (
                  <p className="muted kind">{KIND_NOTE[category.kind]}</p>
                )}
                <ul>
                  {shown.map((sub) => (
                    <li key={sub.id}>
                      <button
                        type="button"
                        className="row-button"
                        onClick={() => {
                          setTask({ kind: 'edit-subcategory', id: sub.id });
                        }}
                      >
                        {sub.name}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="category-actions">
                  <button
                    type="button"
                    className="link-button"
                    aria-label={`Add a sub-category to ${category.name}`}
                    onClick={() => {
                      setTask({ kind: 'new-subcategory', categoryId: category.id });
                    }}
                  >
                    + Sub-category
                  </button>
                  <button
                    type="button"
                    className="link-button"
                    aria-label={`Edit ${category.name}`}
                    onClick={() => {
                      setTask({ kind: 'edit-category', id: category.id });
                    }}
                  >
                    Edit category
                  </button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setTask({ kind: 'new-category' });
        }}
      >
        + Category
      </button>

      {archived.length > 0 && (
        <>
          <h2 className="section-title">Archived</h2>
          <p className="muted small">
            Hidden from pickers. Their transactions keep them, and reports still count them.
          </p>
          <ul className="plain-list archived-list">
            {archived.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="row-button"
                  onClick={() => {
                    setTask({
                      kind: item.type === 'category' ? 'edit-category' : 'edit-subcategory',
                      id: item.id,
                    });
                  }}
                >
                  {item.name}
                  {item.parent && <span className="muted small"> in {item.parent}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {task && (
        <CategorySheet
          db={db}
          household={household}
          tree={tree.value}
          task={task}
          onClose={(changed) => {
            setTask(null);
            if (changed) setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

interface ArchivedItem {
  type: 'category' | 'subcategory';
  id: Id;
  name: string;
  parent: string | null;
}

/** Archived categories, and archived sub-categories of active categories. */
function archivedItems(tree: readonly CategoryTree[]): ArchivedItem[] {
  return tree.flatMap(({ category, subcategories }): ArchivedItem[] =>
    category.archived
      ? [{ type: 'category', id: category.id, name: category.name, parent: null }]
      : subcategories
          .filter((s) => s.archived)
          .map((s) => ({ type: 'subcategory', id: s.id, name: s.name, parent: category.name })),
  );
}
