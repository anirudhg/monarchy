import { describe, expect, it } from 'vitest';
import { checkName, MAX_NAME_LENGTH, pickerGroups } from './categories';
import type { Category, Subcategory } from './model';

function category(id: string, name: string, extra: Partial<Category> = {}): Category {
  return {
    id,
    householdId: 'h1',
    key: null,
    name,
    kind: 'expense',
    sortOrder: 0,
    archived: false,
    ...extra,
  };
}

function sub(id: string, categoryId: string, name: string, archived = false): Subcategory {
  return { id, householdId: 'h1', categoryId, key: null, name, sortOrder: 0, archived };
}

describe('checkName', () => {
  const siblings = [
    { id: 'a', name: 'Groceries' },
    { id: 'b', name: 'Coffee Shops' },
  ];

  it('trims and collapses spaces', () => {
    expect(checkName('  Date   nights ', siblings)).toEqual({ ok: true, name: 'Date nights' });
  });

  it('rejects an empty name', () => {
    expect(checkName('   ', siblings)).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('rejects a name that is too long', () => {
    expect(checkName('x'.repeat(MAX_NAME_LENGTH + 1), siblings)).toMatchObject({
      ok: false,
      reason: 'too-long',
    });
    expect(checkName('x'.repeat(MAX_NAME_LENGTH), siblings).ok).toBe(true);
  });

  it('rejects a duplicate, ignoring case and spacing, and names where it is', () => {
    expect(
      checkName(' coffee  shops', siblings, { what: 'sub-category', where: 'Food & Dining' }),
    ).toEqual({
      ok: false,
      reason: 'duplicate',
      message:
        'A sub-category named “Coffee Shops” already exists in Food & Dining. Choose a different name.',
    });
    expect(checkName('groceries', siblings, { what: 'category' })).toMatchObject({
      message: 'A category named “Groceries” already exists. Choose a different name.',
    });
  });

  it('lets an item keep its own name, or change its case', () => {
    expect(checkName('groceries', siblings, { selfId: 'a' })).toEqual({
      ok: true,
      name: 'groceries',
    });
  });
});

describe('pickerGroups', () => {
  const tree = [
    {
      category: category('food', 'Food & Dining'),
      subcategories: [sub('groceries', 'food', 'Groceries'), sub('old', 'food', 'Old', true)],
    },
    {
      category: category('gone', 'Gone', { archived: true }),
      subcategories: [sub('gone-sub', 'gone', 'Gone sub')],
    },
    { category: category('empty', 'Empty'), subcategories: [] },
  ];

  it('offers only active sub-categories of active categories, and skips empty groups', () => {
    expect(pickerGroups(tree)).toEqual([
      { label: 'Food & Dining', options: [{ id: 'groceries', name: 'Groceries' }] },
    ]);
  });

  it('keeps the current choice even when it is archived', () => {
    expect(pickerGroups(tree, { keep: 'gone-sub' })).toEqual([
      { label: 'Food & Dining', options: [{ id: 'groceries', name: 'Groceries' }] },
      { label: 'Gone', options: [{ id: 'gone-sub', name: 'Gone sub (archived)' }] },
    ]);
  });

  it('leaves out excluded sub-categories', () => {
    expect(pickerGroups(tree, { exclude: new Set(['groceries']) })).toEqual([]);
  });
});
