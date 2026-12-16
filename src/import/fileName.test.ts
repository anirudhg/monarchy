import { describe, expect, it } from 'vitest';
import { readFileNameHints } from './fileName';

describe('readFileNameHints', () => {
  it('reads the account and date range from a Chase file name', () => {
    expect(readFileNameHints('Chase1234_Activity20250101_20251231_20260105.CSV')).toEqual({
      last4: '1234',
      from: '2025-01-01',
      to: '2025-12-31',
    });
  });

  it('ends the range at the download date when the range runs past it', () => {
    expect(readFileNameHints('Chase1234_Activity20261101_20261231_20261210.CSV')).toEqual({
      last4: '1234',
      from: '2026-11-01',
      to: '2026-12-10',
    });
  });

  it('reads just the account from a short Chase name', () => {
    expect(readFileNameHints('Chase5678_Activity_20261208.CSV')).toEqual({
      last4: '5678',
      from: null,
      to: null,
    });
  });

  it('ignores impossible or backwards dates', () => {
    expect(readFileNameHints('Chase1234_Activity20251399_20251231_x.CSV').from).toBeNull();
    expect(readFileNameHints('Chase1234_Activity20251231_20250101_x.CSV').from).toBeNull();
  });

  it('returns no hints for other names', () => {
    expect(readFileNameHints('activity.csv')).toEqual({ last4: null, from: null, to: null });
    expect(readFileNameHints('my chase export.csv').last4).toBeNull();
  });
});

describe('file name date limits (audit F3)', () => {
  it('ignores a range outside 1900 to 2100', () => {
    expect(readFileNameHints('Chase1234_Activity00000101_99991231.CSV')).toEqual({
      last4: '1234',
      from: null,
      to: null,
    });
  });
});
