import { useState, type SyntheticEvent } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { CategoryKind, Household, Id } from '../domain/model';
import {
  CategoryChangeError,
  countTransactions,
  createCategory,
  createSubcategory,
  deleteCategory,
  deleteSubcategory,
  renameCategory,
  renameSubcategory,
  setCategoryArchived,
  setSubcategoryArchived,
} from '../storage/categories';
import type { MonarchyDb } from '../storage/schema';
import { CategorySelect } from './CategorySelect';
import { Sheet } from './Sheet';

export type CategoryTask =
  | { kind: 'new-category' }
  | { kind: 'new-subcategory'; categoryId: Id }
  | { kind: 'edit-category'; id: Id }
  | { kind: 'edit-subcategory'; id: Id };

interface Props {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  task: CategoryTask;
  /** `changed` is true when something was saved, so the list reloads. */
  onClose: (changed: boolean) => void;
}

const KIND_LABEL: Record<CategoryKind, string> = {
  expense: 'Spending',
  income: 'Income',
  saving: 'Saving',
  transfer: 'Other (not income, spending or saving)',
};

/** What a task is about, looked up in the tree. Null if it's gone. */
function subject(tree: readonly CategoryTree[], task: CategoryTask) {
  if (task.kind === 'edit-category') {
    const entry = tree.find((t) => t.category.id === task.id);
    return entry
      ? {
          type: 'category' as const,
          id: entry.category.id,
          name: entry.category.name,
          archived: entry.category.archived,
          deletes: entry.subcategories.map((s) => s.id),
        }
      : null;
  }
  if (task.kind === 'edit-subcategory') {
    for (const { category, subcategories } of tree) {
      const sub = subcategories.find((s) => s.id === task.id);
      if (sub) {
        return {
          type: 'subcategory' as const,
          id: sub.id,
          name: sub.name,
          archived: sub.archived,
          parentArchived: category.archived,
          deletes: [sub.id],
        };
      }
    }
  }
  return null;
}

/** Run a change; show its message if it's refused. */
function useChange(onClose: (changed: boolean) => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
      onClose(true);
    } catch (e) {
      if (!(e instanceof CategoryChangeError)) console.error(e);
      setError(
        e instanceof CategoryChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setBusy(false);
    }
  };
  return { error, busy, run };
}

export function CategorySheet(props: Props) {
  const { task, onClose } = props;
  if (task.kind === 'new-category' || task.kind === 'new-subcategory') {
    return <CreateSheet {...props} task={task} />;
  }
  const item = subject(props.tree, task);
  if (!item) {
    return (
      <Sheet
        title="Not found"
        onClose={() => {
          onClose(true);
        }}
      >
        <p>That item no longer exists.</p>
      </Sheet>
    );
  }
  return <EditSheet {...props} item={item} />;
}

function CreateSheet({
  db,
  household,
  tree,
  task,
  onClose,
}: Props & { task: Extract<CategoryTask, { kind: 'new-category' | 'new-subcategory' }> }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>('expense');
  const { error, busy, run } = useChange(onClose);
  const parent =
    task.kind === 'new-subcategory'
      ? tree.find((t) => t.category.id === task.categoryId)?.category.name
      : undefined;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(() =>
      task.kind === 'new-category'
        ? createCategory(db, { householdId: household.id, name, kind })
        : createSubcategory(db, { householdId: household.id, categoryId: task.categoryId, name }),
    );
  };

  return (
    <Sheet
      title={parent ? `New sub-category in ${parent}` : 'New category'}
      onClose={() => {
        onClose(false);
      }}
    >
      <form onSubmit={submit}>
        <label className="field">
          <span className="muted small">Name</span>
          <input
            value={name}
            autoComplete="off"
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        {task.kind === 'new-category' && (
          <label className="field">
            <span className="muted small">Counts as</span>
            <select
              value={kind}
              onChange={(e) => {
                // The options are exactly the CategoryKind values.
                setKind(e.target.value as CategoryKind);
              }}
            >
              {Object.entries(KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          Create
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
      </form>
    </Sheet>
  );
}

function EditSheet({
  db,
  household,
  tree,
  item,
  onClose,
}: Props & { item: NonNullable<ReturnType<typeof subject>> }) {
  const [name, setName] = useState(item.name);
  const [deleting, setDeleting] = useState<{ count: number } | null>(null);
  const [moveTo, setMoveTo] = useState<Id | null>(null);
  const { error, busy, run } = useChange(onClose);
  const isCategory = item.type === 'category';
  const noun = isCategory ? 'category' : 'sub-category';

  const rename = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(() =>
      isCategory
        ? renameCategory(db, household.id, item.id, name)
        : renameSubcategory(db, household.id, item.id, name),
    );
  };
  const archive = (archived: boolean) =>
    run(() =>
      isCategory
        ? setCategoryArchived(db, household.id, item.id, archived)
        : setSubcategoryArchived(db, household.id, item.id, archived),
    );
  const remove = () =>
    run(() =>
      isCategory
        ? deleteCategory(db, household.id, item.id, moveTo)
        : deleteSubcategory(db, household.id, item.id, moveTo),
    );

  const close = () => {
    onClose(false);
  };

  if (deleting) {
    const others = item.deletes.length - (isCategory ? 0 : 1);
    return (
      <Sheet title={`Delete ${item.name}?`} onClose={close}>
        {isCategory && others > 0 && (
          <p>
            Its {others} sub-categor{others === 1 ? 'y goes' : 'ies go'} too.
          </p>
        )}
        {deleting.count === 0 ? (
          <p className="muted">No transactions are filed here.</p>
        ) : (
          <>
            <p>
              {deleting.count === 1
                ? '1 transaction will become uncategorized.'
                : `${deleting.count.toLocaleString()} transactions will become uncategorized.`}
            </p>
            <CategorySelect
              label={`File ${deleting.count === 1 ? 'it' : 'them'} under (optional)`}
              tree={tree}
              value={moveTo}
              onChange={setMoveTo}
              exclude={new Set(item.deletes)}
              allowNone
              noneLabel="Leave uncategorized"
            />
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" disabled={busy} onClick={() => void remove()}>
          Delete {item.name}
        </button>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet title={`Edit ${noun}`} onClose={close}>
      <form onSubmit={rename}>
        <label className="field">
          <span className="muted small">Name</span>
          <input
            value={name}
            autoComplete="off"
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || name === item.name}>
          Save
        </button>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
      </form>

      <div className="sheet-section">
        {item.archived ? (
          <>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void archive(false)}
            >
              Restore
            </button>
            {item.type === 'subcategory' && item.parentArchived && (
              <p className="muted small">Its category is archived too; restore that to see it.</p>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void archive(true)}
            >
              Archive
            </button>
            <p className="muted small">
              Hides it from pickers. Its transactions keep it, and reports still count them.
            </p>
          </>
        )}
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            void countTransactions(db, household.id, item.deletes).then(
              (count) => {
                setDeleting({ count });
              },
              (e: unknown) => {
                console.error(e);
              },
            );
          }}
        >
          Delete…
        </button>
      </div>
    </Sheet>
  );
}
