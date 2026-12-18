import { describe, expect, it } from 'vitest';
import { describeDates, summarizePicks } from './filterText';

describe('summarizePicks', () => {
  it('says All, None, the one name, or how many of how many', () => {
    expect(summarizePicks(['Groceries', 'Gas'], 2)).toBe('All');
    expect(summarizePicks([], 5)).toBe('None');
    expect(summarizePicks(['Groceries'], 5)).toBe('Groceries');
    expect(summarizePicks(['Groceries', 'Gas'], 5)).toBe('2 of 5');
    expect(summarizePicks(['Groceries', 'Gas', 'Rent'], 4)).toBe('All but 1');
  });
});

describe('describeDates', () => {
  it('describes a range, an open end, or no dates', () => {
    expect(describeDates(null, null)).toBeNull();
    expect(describeDates('2026-12-01', '2026-12-31')).toBe('Dec 1, 2026 – Dec 31, 2026');
    expect(describeDates('2026-12-01', null)).toBe('From Dec 1, 2026');
    expect(describeDates(null, '2026-12-31')).toBe('Until Dec 31, 2026');
  });
});
