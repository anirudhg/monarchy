import { minor, type Minor } from '../domain/money';
import type { Id } from '../domain/model';
import { noParts, type PaycheckTemplate, type Total } from '../domain/paychecks';
import type { UpgradeTx } from './schema';

/** The built-in name Equity had before you renamed it. */
const OLD_EQUITY = ['RSU', 'Income'].join(' ');

/** Renames the built-in sub-category to Equity, unless you renamed it yourself. */
export async function renameEquity(tx: UpgradeTx): Promise<void> {
  const store = tx.objectStore('subcategories');
  for (const sub of await store.getAll()) {
    if (sub.key === 'rsu-income' && sub.name === OLD_EQUITY) {
      await store.put({ ...sub, name: 'Equity' });
    }
  }
}

/** A template as v12 (v0.58.0) stored it: deduction lines, each with its own sub-category. */
interface V12Line {
  amount: number;
  subcategoryId: Id | null;
}
interface V12Version {
  from: string;
  gross: number;
  lines: V12Line[];
}

/** Whether a stored value is an object with these fields, of any type yet. */
function hasFields<K extends string>(value: unknown, ...keys: K[]): value is Record<K, unknown> {
  return typeof value === 'object' && value !== null && keys.every((key) => key in value);
}

function v12Versions(value: unknown): V12Version[] | null {
  if (!hasFields(value, 'versions') || !Array.isArray(value.versions)) return null;
  const versions: V12Version[] = [];
  const stored: unknown[] = value.versions;
  for (const v of stored) {
    if (
      !hasFields(v, 'from', 'gross', 'lines') ||
      typeof v.from !== 'string' ||
      !Number.isSafeInteger(v.gross)
    )
      return null;
    if (typeof v.gross !== 'number' || !Array.isArray(v.lines)) return null;
    const lines: V12Line[] = [];
    const storedLines: unknown[] = v.lines;
    for (const line of storedLines) {
      if (!hasFields(line, 'amount', 'subcategoryId') || typeof line.amount !== 'number')
        return null;
      if (!Number.isSafeInteger(line.amount)) return null;
      const sub = line.subcategoryId;
      lines.push({ amount: line.amount, subcategoryId: typeof sub === 'string' ? sub : null });
    }
    versions.push({ from: v.from, gross: v.gross, lines });
  }
  return versions;
}

/** Where a v12 line goes now, by its sub-category; anything else is Benefits, the rest. */
const TOTAL_BY_KEY: Readonly<Record<string, Total>> = {
  taxes: 'taxes',
  retirement: 'retirement',
  'health-savings': 'healthSavings',
  brokerage: 'espp',
  'rsu-income': 'espp',
};

/**
 * Converts v12 templates to fixed totals (decision 0029): each line goes to Taxes, 401(k), HSA
 * or ESPP by its sub-category, and take home is gross pay less every line, so Benefits is
 * the rest. Share vests and check-ins are dropped: check-ins now read the stub's year to date.
 */
export async function convertPaychecks(tx: UpgradeTx): Promise<void> {
  const keys = new Map<Id, string | null>(
    (await tx.objectStore('subcategories').getAll()).map((s) => [s.id, s.key]),
  );
  const store = tx.objectStore('paychecks');
  // Records are read as unknown: they were written in the v12 shape, not today's type.
  const records: unknown[] = await store.getAll();
  for (const record of records) {
    const versions = v12Versions(record);
    if (!versions || !hasFields(record, 'id', 'householdId', 'name', 'merchantKey', 'createdAt'))
      continue;
    const { id, householdId, name, merchantKey, createdAt } = record;
    if (typeof id !== 'string' || typeof householdId !== 'string') continue;
    if (typeof name !== 'string' || typeof merchantKey !== 'string') continue;
    if (typeof createdAt !== 'string') continue;
    const converted: PaycheckTemplate = {
      id,
      householdId,
      name,
      merchantKey,
      createdAt,
      checkIns: [],
      versions: versions.map((v) => {
        const parts = noParts();
        let out = 0;
        for (const line of v.lines) {
          out += line.amount;
          const key = line.subcategoryId === null ? null : keys.get(line.subcategoryId);
          const into = key === null || key === undefined ? undefined : TOTAL_BY_KEY[key];
          if (into) parts[into].push(minor(line.amount));
        }
        const takeHome: Minor = minor(v.gross - out);
        return { from: v.from, gross: minor(v.gross), takeHome, parts };
      }),
    };
    await store.put(converted);
  }
}
