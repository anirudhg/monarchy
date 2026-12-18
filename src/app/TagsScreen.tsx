import { useState, type SyntheticEvent } from 'react';
import type { Household, Tag } from '../domain/model';
import { listRules } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { createTag, deleteTag, listTags, renameTag, TagChangeError } from '../storage/tags';
import { listTransactions } from '../storage/transactions';
import { Sheet } from './Sheet';
import { useAsync } from './useAsync';
import { Skeleton } from './Loading';

/** Settings › Tags: One-off first, then yours by name (decision 0031). */
export function TagsScreen({
  db,
  household,
  onChanged,
}: {
  db: MonarchyDb;
  household: Household;
  /** After a tag is made, renamed or deleted, so other pages reload. */
  onChanged: () => void;
}) {
  const [version, setVersion] = useState(0);
  // A tag to edit, or 'new'.
  const [editing, setEditing] = useState<Tag | 'new' | null>(null);
  const data = useAsync(() => listTags(db, household.id), [db, household.id, version], {
    keepPrevious: true,
  });

  return (
    <section aria-labelledby="tags-title" aria-busy={data.status === 'loading' || undefined}>
      <h1 id="tags-title">Tags</h1>
      {data.status === 'error' && <p role="alert">Couldn’t load tags. Try reopening the app.</p>}
      {data.status === 'loading' && <Skeleton shape="rows" />}
      {data.status === 'ready' && (
        <>
          <ul className="plain-list rule-list" aria-label="Tags">
            {data.value.map((tag) => (
              <li key={tag.id}>
                <button
                  type="button"
                  className="row-button"
                  onClick={() => {
                    setEditing(tag);
                  }}
                >
                  {tag.name}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setEditing('new');
            }}
          >
            + Tag
          </button>
          {editing && (
            <TagSheet
              db={db}
              household={household}
              tag={editing === 'new' ? null : editing}
              onClose={(changed) => {
                setEditing(null);
                if (!changed) return;
                setVersion((v) => v + 1);
                onChanged();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

const FAILED = 'Something went wrong. Nothing was changed.';

/** Name a new tag, or rename or delete one. One-off can't be deleted. */
function TagSheet({
  db,
  household,
  tag,
  onClose,
}: {
  db: MonarchyDb;
  household: Household;
  /** Null: a new tag. */
  tag: Tag | null;
  onClose: (changed: boolean) => void;
}) {
  const [name, setName] = useState(tag?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // How many transactions and rules have it, once Delete is tapped.
  const [deleting, setDeleting] = useState<{ transactions: number; rules: number } | null>(null);

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
      onClose(true);
    } catch (e) {
      if (!(e instanceof TagChangeError)) console.error(e);
      setError(e instanceof TagChangeError ? e.message : FAILED);
      setBusy(false);
    }
  };

  const save = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(() =>
      tag ? renameTag(db, household.id, tag.id, name) : createTag(db, household.id, name),
    );
  };

  const askDelete = async (id: string) => {
    setError(null);
    try {
      const [transactions, rules] = await Promise.all([
        listTransactions(db, household.id),
        listRules(db, household.id),
      ]);
      setDeleting({
        transactions: transactions.filter((t) => t.tagIds.includes(id)).length,
        rules: rules.filter((r) => r.tagIds?.includes(id)).length,
      });
    } catch (e) {
      console.error(e);
      setError(FAILED);
    }
  };

  const errorLine = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
  const close = () => {
    onClose(false);
  };

  if (tag && deleting) {
    const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? '' : 's'}`;
    return (
      <Sheet title="Delete this tag?" onClose={close}>
        <p>
          It comes off {plural(deleting.transactions, 'transaction')}
          {deleting.rules > 0 && ` and ${plural(deleting.rules, 'rule')}`}.
        </p>
        {errorLine}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => deleteTag(db, household.id, tag.id))}
        >
          Delete tag
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setDeleting(null);
          }}
        >
          Keep it
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet title={tag ? 'Edit tag' : 'New tag'} onClose={close}>
      <form onSubmit={save}>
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
        {errorLine}
        <button type="submit" disabled={busy}>
          Save
        </button>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
        {tag && tag.key !== 'one-off' && (
          <button
            type="button"
            className="link-button danger"
            onClick={() => void askDelete(tag.id)}
          >
            Delete tag…
          </button>
        )}
      </form>
    </Sheet>
  );
}
