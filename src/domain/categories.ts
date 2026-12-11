import type { Category, Id, Subcategory } from './model';

/** Pure rules for managing categories. Storage enforces them; the UI shows their messages. */

export const MAX_NAME_LENGTH = 40;

export type NameCheck =
  | { ok: true; name: string }
  | { ok: false; reason: 'empty' | 'too-long' | 'duplicate'; message: string };

const comparable = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export interface NameContext {
  /** The item being named or renamed, so it can keep its own name. */
  selfId?: Id;
  /** For the message: what is being named, and the category it's in (for sub-categories). */
  what?: 'category' | 'sub-category';
  where?: string;
}

/**
 * Clean up a category or sub-category name and check it against its siblings
 * (archived ones included, so restoring one never creates a duplicate).
 * Duplicates are refused outright: two items with the same name would make
 * reports and pickers ambiguous.
 */
export function checkName(
  input: string,
  siblings: readonly { id: Id; name: string }[],
  { selfId, what = 'category', where }: NameContext = {},
): NameCheck {
  const name = input.trim().replace(/\s+/g, ' ');
  if (name === '') return { ok: false, reason: 'empty', message: 'Enter a name.' };
  if (name.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      reason: 'too-long',
      message: `Keep it to ${String(MAX_NAME_LENGTH)} characters or fewer.`,
    };
  }
  const key = comparable(name);
  const clash = siblings.find((s) => s.id !== selfId && comparable(s.name) === key);
  if (clash) {
    const place = where ? ` in ${where}` : '';
    return {
      ok: false,
      reason: 'duplicate',
      message: `A ${what} named “${clash.name}” already exists${place}. Choose a different name.`,
    };
  }
  return { ok: true, name };
}

export interface CategoryTree {
  category: Category;
  subcategories: Subcategory[];
}

export interface PickerGroup {
  label: string;
  options: { id: Id; name: string }[];
}

/**
 * Options for a sub-category picker, grouped by category. Archived ones are
 * hidden, except `keep` (a transaction's current choice), so the picker can
 * still show it.
 */
export function pickerGroups(
  tree: readonly CategoryTree[],
  { keep, exclude }: { keep?: Id | null; exclude?: ReadonlySet<Id> } = {},
): PickerGroup[] {
  return tree
    .map(({ category, subcategories }) => ({
      label: category.name,
      options: subcategories
        .filter((s) => !exclude?.has(s.id))
        .filter((s) => s.id === keep || (!s.archived && !category.archived))
        .map((s) => ({
          id: s.id,
          name: s.archived || category.archived ? `${s.name} (archived)` : s.name,
        })),
    }))
    .filter((group) => group.options.length > 0);
}
