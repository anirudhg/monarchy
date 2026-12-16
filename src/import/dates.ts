import type { IsoDate } from '../domain/model';

/**
 * Parse a US bank date, "MM/DD/YYYY" (or "M/D/YYYY", or a 2-digit year
 * meaning 20YY), into "YYYY-MM-DD". Returns null for anything else, for
 * impossible dates like 02/30/2026, and for years outside 1900 to 2100.
 */
export function parseUsDate(input: string): IsoDate | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(input.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const yearText = match[3] ?? '';
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  // No bank statement is from before 1900 or after 2100; dates out there are mistakes or
  // attacks, and would make every month between them count (audit F3).
  if (year < 1900 || year > 2100) return null;
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Whole days from a to b (b - a). Both are "YYYY-MM-DD". */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "YYYY-MM" for a "YYYY-MM-DD" date. */
export function monthOf(date: IsoDate): string {
  return date.slice(0, 7);
}

/** "YYYY-MM-DD", checked: null for anything else or an impossible date. */
export function parseIsoDate(input: string): IsoDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!match) return null;
  return parseUsDate(`${match[2] ?? ''}/${match[3] ?? ''}/${match[1] ?? ''}`);
}

/** A date as banks write them in CSV files: US style or YYYY-MM-DD. */
export function parseBankDate(input: string): IsoDate | null {
  return parseUsDate(input) ?? parseIsoDate(input);
}
