import { describe, expect, it } from 'vitest';
import { addToAiLog, aiLogRows, monthKey } from './aiLog';

describe('monthKey', () => {
  it('is the local year and month', () => {
    expect(monthKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12');
    expect(monthKey(new Date(2027, 0, 1))).toBe('2027-01');
  });
});

describe('addToAiLog', () => {
  it('adds to the month, starting from nothing', () => {
    const log = addToAiLog({}, '2026-12', { categorized: 340 });
    expect(addToAiLog(log, '2026-12', { changed: 1 })).toEqual({
      '2026-12': { categorized: 340, changed: 1 },
    });
    expect(addToAiLog(log, '2027-01', { changed: 2 })).toEqual({
      '2026-12': { categorized: 340, changed: 0 },
      '2027-01': { categorized: 0, changed: 2 },
    });
  });
});

describe('aiLogRows', () => {
  it('lists months newest first, with the share of AI picks you changed', () => {
    expect(
      aiLogRows({
        '2026-12': { categorized: 340, changed: 12 },
        '2027-01': { categorized: 210, changed: 3 },
        '2027-02': { categorized: 0, changed: 1 },
      }),
    ).toEqual([
      { month: '2027-02', categorized: 0, changed: 1, percent: null },
      { month: '2027-01', categorized: 210, changed: 3, percent: 1 },
      { month: '2026-12', categorized: 340, changed: 12, percent: 4 },
    ]);
  });
});
