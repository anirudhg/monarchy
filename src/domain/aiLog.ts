/**
 * A monthly log of AI's picks and how many you changed, kept on the phone (PLAN.md: the
 * share you change should go down over time). A change counts in the month you make it.
 */

/** "2026-12". */
export type MonthKey = string;

export interface AiLogMonth {
  /** Transactions AI put in a category that month. */
  categorized: number;
  /** Transactions AI had categorized that you moved to another category that month. */
  changed: number;
}

export type AiLog = Readonly<Record<MonthKey, AiLogMonth>>;

/** The local year and month of a date. */
export function monthKey(date: Date): MonthKey {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function addToAiLog(log: AiLog, month: MonthKey, add: Partial<AiLogMonth>): AiLog {
  const current = log[month] ?? { categorized: 0, changed: 0 };
  return {
    ...log,
    [month]: {
      categorized: current.categorized + (add.categorized ?? 0),
      changed: current.changed + (add.changed ?? 0),
    },
  };
}

export interface AiLogRow extends AiLogMonth {
  month: MonthKey;
  /** Changed as a whole percent of categorized, or null when AI categorized nothing that month. */
  percent: number | null;
}

/** Newest month first. */
export function aiLogRows(log: AiLog): AiLogRow[] {
  return Object.entries(log)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, m]) => ({
      month,
      ...m,
      percent: m.categorized === 0 ? null : Math.round((m.changed / m.categorized) * 100),
    }));
}
