import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from './defaultCategories';
import { SUBCATEGORY_DEFINITIONS } from './subcategoryDefinitions';

describe('SUBCATEGORY_DEFINITIONS', () => {
  const subKeys = DEFAULT_CATEGORIES.flatMap((c) => c.subcategories.map(([key]) => key));

  it('defines every built-in sub-category, and nothing else', () => {
    expect(Object.keys(SUBCATEGORY_DEFINITIONS).sort()).toEqual([...subKeys].sort());
  });

  it('has a non-empty one-line description for each', () => {
    for (const [key, definition] of Object.entries(SUBCATEGORY_DEFINITIONS)) {
      expect(definition.covers.trim(), key).not.toBe('');
      expect(definition.covers, key).not.toContain('\n');
      if (definition.notHere !== null) {
        expect(definition.notHere.trim(), key).not.toBe('');
        expect(definition.notHere, key).not.toContain('\n');
      }
    }
  });

  it('includes the decided borderline calls', () => {
    expect(SUBCATEGORY_DEFINITIONS['groceries']?.covers).toContain('Costco');
    expect(SUBCATEGORY_DEFINITIONS['shopping']?.covers).toContain('Amazon');
    expect(SUBCATEGORY_DEFINITIONS['auto-maintenance']?.covers).toContain('registration');
    expect(SUBCATEGORY_DEFINITIONS['transfer']?.notHere).toContain('unsure');
  });
});
