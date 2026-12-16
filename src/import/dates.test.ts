import { describe, expect, it } from 'vitest';
import { daysBetween, monthOf, parseUsDate } from './dates';

describe('parseUsDate', () => {
  it.each([
    ['12/01/2026', '2026-12-01'],
    ['1/5/2026', '2026-01-05'],
    ['02/29/2028', '2028-02-29'],
    ['03/04/26', '2026-03-04'],
    [' 07/04/2026 ', '2026-07-04'],
  ])('parses %j', (input, expected) => {
    expect(parseUsDate(input)).toBe(expected);
  });

  it.each(['2026-12-01', '13/01/2026', '00/10/2026', '02/29/2026', '04/31/2026', '12/1', '', 'x'])(
    'rejects %j',
    (input) => {
      expect(parseUsDate(input)).toBeNull();
    },
  );
});

describe('date helpers', () => {
  it('counts days between dates, across month and year ends', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2026-03-10', '2026-03-08')).toBe(-2);
  });

  it('extracts the month', () => {
    expect(monthOf('2026-12-09')).toBe('2026-12');
  });
});

describe('date limits (audit F3)', () => {
  it('refuses years before 1900 or after 2100', () => {
    expect(parseUsDate('01/01/0001')).toBeNull();
    expect(parseUsDate('12/31/1899')).toBeNull();
    expect(parseUsDate('12/31/9999')).toBeNull();
    expect(parseUsDate('01/01/2101')).toBeNull();
    expect(parseUsDate('01/01/1900')).toBe('1900-01-01');
    expect(parseUsDate('12/31/2100')).toBe('2100-12-31');
  });
});
