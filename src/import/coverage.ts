import type { IsoDate } from '../domain/model';

export type MonthStatus = 'uploaded' | 'not-uploaded';

export interface MonthCoverage {
  /** "YYYY-MM" */
  month: string;
  status: MonthStatus;
}

export interface AccountCoverage {
  months: MonthCoverage[];
  /** The latest date any upload covers, or null if nothing is uploaded yet. */
  uploadedThrough: IsoDate | null;
  notUploadedCount: number;
}

interface Range {
  coversFrom: IsoDate;
  coversTo: IsoDate;
}

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function monthName(index: number): string {
  return `${String(Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * Month-by-month coverage for one account, from its first uploaded month up to the
 * current month. A month counts as uploaded if any upload covers part of it, which
 * keeps gaps meaningful ("nothing for March") rather than nagging about a few days.
 */
export function accountCoverage(imports: readonly Range[], today: IsoDate): AccountCoverage {
  if (imports.length === 0) return { months: [], uploadedThrough: null, notUploadedCount: 0 };

  const covered = new Set<number>();
  let first = Infinity;
  let uploadedThrough: IsoDate = imports[0]?.coversTo ?? today;
  for (const { coversFrom, coversTo } of imports) {
    const start = monthIndex(coversFrom);
    const end = monthIndex(coversTo);
    first = Math.min(first, start);
    for (let m = start; m <= end; m++) covered.add(m);
    if (coversTo > uploadedThrough) uploadedThrough = coversTo;
  }

  // A loop, not a spread: Safari throws past 65,536 arguments (audit F3).
  let last = monthIndex(today);
  for (const m of covered) if (m > last) last = m;
  const months: MonthCoverage[] = [];
  for (let m = first; m <= last; m++) {
    months.push({ month: monthName(m), status: covered.has(m) ? 'uploaded' : 'not-uploaded' });
  }
  return {
    months,
    uploadedThrough,
    notUploadedCount: months.filter((m) => m.status === 'not-uploaded').length,
  };
}
