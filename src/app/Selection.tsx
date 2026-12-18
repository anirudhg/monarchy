import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Tag, Transaction } from '../domain/model';
import type { NewSubcategoryOffer } from '../domain/picker';
import { tagCoverage } from '../domain/tags';
import { CategoryChangeError } from '../storage/categories';
import { pickCategoryForAll } from '../storage/picker';
import type { MonarchyDb } from '../storage/schema';
import { listTags, setTagOnAll, TagChangeError } from '../storage/tags';
import { CategoryPicker } from './CategoryPicker';
import { NewSubcategorySheet } from './NewSubcategorySheet';
import { TagPicker } from './TagPicker';
import type { RowSelect } from './TransactionRow';
import { useAsync } from './useAsync';

export interface Selection {
  on: boolean;
  /** The ticked transactions among those that can be picked, in list order. */
  picked: Transaction[];
  /** How many can be picked. */
  pickable: number;
  /** Goes up whenever the ticks change, so a result line can step aside. */
  version: number;
  start: () => void;
  stop: () => void;
  toggleAll: () => void;
  /** A row's tick while selecting; undefined when not selecting. */
  row: (t: Transaction) => RowSelect | undefined;
}

/** Which transactions are ticked: kept by a screen, worked out against its list (`selecting`). */
export interface SelectionState {
  on: boolean;
  ids: ReadonlySet<Id>;
  version: number;
  set: (on: boolean, ids: ReadonlySet<Id>) => void;
}

/** Ticking transactions in a list, to categorize or tag them together (decision 0033). */
export function useSelection(): SelectionState {
  const [state, setState] = useState<{ on: boolean; ids: ReadonlySet<Id>; version: number }>({
    on: false,
    ids: new Set(),
    version: 0,
  });
  return {
    ...state,
    set: (on, ids) => {
      setState((before) => ({ on, ids, version: before.version + 1 }));
    },
  };
}

/**
 * The selection over a list: only those shown can be ticked, and `canPick` leaves out rows
 * Monarchy works out itself.
 */
export function selecting(
  state: SelectionState,
  shown: readonly Transaction[],
  canPick: (t: Transaction) => boolean = () => true,
): Selection {
  const { on, ids, version, set } = state;
  const pickable = shown.filter(canPick);
  const picked = pickable.filter((t) => ids.has(t.id));
  return {
    on,
    picked,
    pickable: pickable.length,
    version,
    start: () => {
      set(true, new Set());
    },
    stop: () => {
      set(false, new Set());
    },
    toggleAll: () => {
      set(true, picked.length === pickable.length ? new Set() : new Set(pickable.map((t) => t.id)));
    },
    row: (t) => {
      if (!on) return undefined;
      if (!canPick(t)) return null;
      return {
        selected: ids.has(t.id),
        onToggle: () => {
          const next = new Set(ids);
          if (next.has(t.id)) next.delete(t.id);
          else next.add(t.id);
          set(true, next);
        },
      };
    },
  };
}

/** Select, or while selecting: Select all (Deselect all) and Done. */
export function SelectButtons({ selection: s }: { selection: Selection }) {
  if (!s.on) {
    return (
      <button type="button" className="secondary" disabled={s.pickable === 0} onClick={s.start}>
        Select
      </button>
    );
  }
  const all = s.pickable > 0 && s.picked.length === s.pickable;
  return (
    <>
      <button type="button" className="secondary" disabled={s.pickable === 0} onClick={s.toggleAll}>
        {all ? 'Deselect all' : 'Select all'}
      </button>
      <button type="button" onClick={s.stop}>
        Done
      </button>
    </>
  );
}

const countOf = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'transaction' : 'transactions'}`;

type Step = { kind: 'bar' } | { kind: 'category' } | { kind: 'tags' } | NewStep;
type NewStep = { kind: 'new'; offer: NewSubcategoryOffer };

/**
 * The bar over the tab bar while selecting: how many are ticked, and Category and Tags for all
 * of them. Each change saves at once.
 */
export function SelectBar({
  db,
  household,
  tree,
  selection,
  onEdited,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  selection: Selection;
  onEdited: () => void;
}) {
  const { picked } = selection;
  const [step, setStep] = useState<Step>({ kind: 'bar' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A result, until the ticks change.
  const [result, setResult] = useState<{ version: number; text: string } | null>(null);
  const [grown, setGrown] = useState<readonly CategoryTree[] | null>(null);
  const categories = grown ?? tree;
  const loadedTags = useAsync(() => listTags(db, household.id), [db, household.id]);
  const [madeTags, setMadeTags] = useState<Tag[] | null>(null);
  const tags = madeTags ?? (loadedTags.status === 'ready' ? loadedTags.value : []);
  // Tags as saved while the picker is open, ahead of the list reloading.
  const [tagged, setTagged] = useState<ReadonlyMap<Id, readonly Id[]>>(new Map());
  const [retagged, setRetagged] = useState(false);

  const ids = picked.map((t) => t.id);
  const fail = (e: unknown) => {
    const known = e instanceof CategoryChangeError || e instanceof TagChangeError;
    if (!known) console.error(e);
    setError(known ? e.message : 'Something went wrong. Nothing was changed.');
  };

  const categorize = async (choice: Id | null, within = categories) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await pickCategoryForAll(db, household.id, ids, choice);
      const name = within.flatMap((e) => e.subcategories).find((s) => s.id === choice)?.name;
      setResult({
        version: selection.version,
        text:
          choice === null || name === undefined
            ? `${countOf(ids.length)} now uncategorized.`
            : `Categorized ${countOf(ids.length)} as ${name}.`,
      });
      onEdited();
    } catch (e) {
      fail(e);
    } finally {
      setStep({ kind: 'bar' });
      setBusy(false);
    }
  };

  if (step.kind === 'category') {
    const first = picked[0]?.subcategoryId;
    const same = picked.every((t) => t.subcategoryId === first);
    return (
      <CategoryPicker
        tree={categories}
        current={same ? first : undefined}
        onPick={(choice) => void categorize(choice)}
        onNew={(offer) => {
          setStep({ kind: 'new', offer });
        }}
        onBack={() => {
          setStep({ kind: 'bar' });
        }}
      />
    );
  }

  if (step.kind === 'new') {
    return (
      <NewSubcategorySheet
        db={db}
        household={household}
        tree={categories}
        offer={step.offer}
        onBack={() => {
          setStep({ kind: 'category' });
        }}
        onSaved={(subcategory) => {
          const next = categories.map((e) =>
            e.category.id === subcategory.categoryId
              ? { ...e, subcategories: [...e.subcategories, subcategory] }
              : e,
          );
          setGrown(next);
          void categorize(subcategory.id, next);
        }}
      />
    );
  }

  if (step.kind === 'tags') {
    const now = picked.map((t) => ({ tagIds: tagged.get(t.id) ?? t.tagIds }));
    const all = tags.filter((t) => tagCoverage(now, t.id) === 'all').map((t) => t.id);
    const some = tags.filter((t) => tagCoverage(now, t.id) === 'some').map((t) => t.id);
    const retag = async (next: readonly Id[], everyTag: Tag[]) => {
      setMadeTags(everyTag);
      const changes = [
        ...next.filter((id) => !all.includes(id)).map((id) => [id, true] as const),
        ...all.filter((id) => !next.includes(id)).map((id) => [id, false] as const),
      ];
      // The tick shows at once; a failed save takes it back.
      const before = tagged;
      const after = new Map(before);
      for (const [tagId, on] of changes) {
        for (const t of picked) {
          const had = (after.get(t.id) ?? t.tagIds).filter((id) => id !== tagId);
          after.set(t.id, on ? [...had, tagId] : had);
        }
      }
      setTagged(after);
      setRetagged(true);
      try {
        for (const [tagId, on] of changes) {
          await setTagOnAll(db, household.id, ids, tagId, on);
        }
      } catch (e) {
        setTagged(before);
        fail(e);
        setStep({ kind: 'bar' });
        onEdited();
      }
    };
    return (
      <TagPicker
        db={db}
        household={household}
        tags={tags}
        picked={all}
        mixed={some}
        onChange={(next, everyTag) => void retag(next, everyTag)}
        onDone={() => {
          setStep({ kind: 'bar' });
          setTagged(new Map());
          if (retagged) onEdited();
          setRetagged(false);
        }}
      />
    );
  }

  const shownResult = result?.version === selection.version ? result.text : null;
  return (
    <div className="select-bar" role="region" aria-label="Selected transactions">
      {error ? (
        <p className="form-error select-count" role="alert">
          {error}
        </p>
      ) : (
        <p className="select-count" role="status">
          {shownResult ?? `${picked.length.toLocaleString()} selected`}
        </p>
      )}
      <button
        type="button"
        className="secondary"
        disabled={picked.length === 0 || busy}
        onClick={() => {
          setError(null);
          setStep({ kind: 'category' });
        }}
      >
        Category
      </button>
      <button
        type="button"
        className="secondary"
        disabled={picked.length === 0 || busy || loadedTags.status !== 'ready'}
        onClick={() => {
          setError(null);
          setStep({ kind: 'tags' });
        }}
      >
        Tags
      </button>
    </div>
  );
}
