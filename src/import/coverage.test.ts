import { describe, expect, it } from 'vitest';
import { accountCoverage } from './coverage';

describe('accountCoverage', () => {
  it('is empty before anything is uploaded', () => {
    expect(accountCoverage([], '2026-12-09')).toEqual({
      months: [],
      uploadedThrough: null,
      notUploadedCount: 0,
    });
  });

  it('lists each month from the first upload to now, marking gaps', () => {
    const coverage = accountCoverage(
      [
        { coversFrom: '2026-08-03', coversTo: '2026-09-30' },
        { coversFrom: '2026-11-01', coversTo: '2026-11-15' },
      ],
      '2026-12-09',
    );
    expect(coverage.months).toEqual([
      { month: '2026-08', status: 'uploaded' },
      { month: '2026-09', status: 'uploaded' },
      { month: '2026-10', status: 'not-uploaded' },
      { month: '2026-11', status: 'uploaded' },
      { month: '2026-12', status: 'not-uploaded' },
    ]);
    expect(coverage.uploadedThrough).toBe('2026-11-15');
    expect(coverage.notUploadedCount).toBe(2);
  });

  it('handles overlapping uploads and year boundaries', () => {
    const coverage = accountCoverage(
      [
        { coversFrom: '2025-11-15', coversTo: '2026-01-20' },
        { coversFrom: '2026-01-01', coversTo: '2026-02-10' },
      ],
      '2026-02-11',
    );
    expect(coverage.months.map((m) => m.month)).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(coverage.notUploadedCount).toBe(0);
  });
});
