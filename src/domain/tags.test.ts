import { describe, expect, it } from 'vitest';
import { tagCoverage } from './tags';

describe('tagCoverage', () => {
  it('says whether all, some or none of the transactions have the tag', () => {
    const tagged = (...tagIds: string[]) => ({ tagIds });
    expect(tagCoverage([tagged('kids'), tagged('kids', 'one-off')], 'kids')).toBe('all');
    expect(tagCoverage([tagged('kids'), tagged()], 'kids')).toBe('some');
    expect(tagCoverage([tagged(), tagged('one-off')], 'kids')).toBe('none');
    expect(tagCoverage([], 'kids')).toBe('none');
  });
});
