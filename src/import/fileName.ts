import type { IsoDate } from '../domain/model';

export interface FileNameHints {
  /** Last 4 digits of the account, when the bank puts them in the file name. */
  last4: string | null;
  /** The date range the export was requested for, when the file name says. */
  from: IsoDate | null;
  to: IsoDate | null;
}

function compactDate(text: string | undefined): IsoDate | null {
  if (!text) return null;
  const iso = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null;
}

/**
 * Read hints from an export's file name. Chase names downloads like
 * "Chase1234_Activity20250101_20251231_20260105.CSV" (account, from, to, downloaded);
 * Amex uses "activity.csv", which has none.
 */
export function readFileNameHints(fileName: string): FileNameHints {
  const chase = /^Chase(\d{4})_Activity(?:(\d{8})_(\d{8})(?:_(\d{8}))?)?/i.exec(fileName);
  if (!chase) return { last4: null, from: null, to: null };
  const from = compactDate(chase[2]);
  const requestedTo = compactDate(chase[3]);
  const downloaded = compactDate(chase[4]);
  // A range can end in the future; nothing after the download date is covered.
  const to = requestedTo && downloaded && downloaded < requestedTo ? downloaded : requestedTo;
  const valid = from !== null && to !== null && from <= to;
  return { last4: chase[1] ?? null, from: valid ? from : null, to: valid ? to : null };
}
