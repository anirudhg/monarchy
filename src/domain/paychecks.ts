import { merchantKey } from './merchantKey';
import { minor, negate, type CurrencyCode, type Minor } from './money';
import type { Id, IsoDate, IsoDateTime, Transaction } from './model';

/**
 * Paycheck breakdown (spec P1–P4, decision 0029). A template, typed once from a pay stub, says
 * what a paycheck's gross pay and deductions are. In reports, each deposit it matches shows as
 * gross pay in and each deduction out: Taxes, Savings, Medical and the rest. The deductions come
 * from the template, the same every paycheck, and gross pay is the deposit plus them, so cash
 * always matches the bank to the cent. A year-to-date check-in spreads what the template missed
 * over the paychecks since the last one. The app never calculates tax.
 */

/** One deduction: positive money out of gross pay (a refund is negative). */
export interface PayLine {
  name: string;
  amount: Minor;
  /** Null once its sub-category is deleted without a new one: Uncategorized. */
  subcategoryId: Id | null;
}

/** The template from a date on. An update adds a version, so older paychecks keep theirs. */
export interface PayVersion {
  from: IsoDate;
  gross: Minor;
  lines: PayLine[];
}

/** Shares withheld for taxes at a vest: RSU Income and Taxes of the same amount. */
export interface ShareVest {
  id: Id;
  date: IsoDate;
  lines: PayLine[];
}

/** Year-to-date totals typed from a pay stub, by deduction name. */
export interface CheckIn {
  id: Id;
  date: IsoDate;
  ytd: { name: string; amount: Minor }[];
}

export interface PaycheckTemplate {
  id: Id;
  householdId: Id;
  /** The employer, as you named it. */
  name: string;
  /** Deposits from this merchant (domain/merchantKey.ts) are this employer's paychecks. */
  merchantKey: string;
  /** Oldest first. */
  versions: PayVersion[];
  vests: ShareVest[];
  checkIns: CheckIn[];
  createdAt: IsoDateTime;
}

/** The merchant shown for a share vest's income. */
export const SHARE_VEST = 'Share vest';

/** The account id given to a template's share vests, which reach no bank account. */
export function vestAccountId(templateId: Id): string {
  return `paycheck:${templateId}`;
}

const total = (lines: readonly PayLine[]) => lines.reduce((sum, line) => sum + line.amount, 0);

/** Gross pay minus the deductions. */
export function takeHome(version: PayVersion): Minor {
  return minor(version.gross - total(version.lines));
}

/** The version for a paycheck: the newest from on or before its date, else the first. */
export function versionFor(template: PaycheckTemplate, date: IsoDate): PayVersion {
  let found: PayVersion | undefined;
  for (const version of template.versions) if (version.from <= date) found = version;
  const first = template.versions[0];
  if (!first) throw new RangeError('A paycheck template has no versions');
  return found ?? first;
}

/** Whether a transaction is one of this template's paychecks: money in from its merchant. */
export function isPaycheck(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'amount' | 'merchant'>,
): boolean {
  return t.amount > 0 && merchantKey(t.merchant) === template.merchantKey;
}

/** The deposit minus the template's take home: positive when more came in. */
export function paycheckDifference(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'amount' | 'date'>,
): Minor {
  return minor(t.amount - takeHome(versionFor(template, t.date)));
}

/**
 * Whether a deposit is more than 1% off the template: a real change (Social Security's cap
 * reached, new benefits), worth an "update?" note. Smaller differences go into gross pay.
 */
export function needsUpdate(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'amount' | 'date'>,
): boolean {
  const expected = takeHome(versionFor(template, t.date));
  return Math.abs(t.amount - expected) * 100 > Math.abs(expected);
}

/** Deduction names match however they're spaced or capitalized. */
function lineKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Per paycheck, by deduction name (lineKey): what check-ins add to the template's amount. */
export type Adjustments = Map<Id, Map<string, number>>;

/**
 * Spreads each check-in's differences over the paychecks since the one before it that year
 * (since January 1 for the first), in cents, the earliest paychecks taking any odd cent. What's
 * recorded counts the template, earlier check-ins and share vests, so the year to date matches
 * the stub at each check-in.
 */
export function checkInAdjustments(
  template: PaycheckTemplate,
  deposits: readonly Pick<Transaction, 'id' | 'date'>[],
): Adjustments {
  const adjustments: Adjustments = new Map();
  const sorted = [...deposits].sort((a, b) => a.date.localeCompare(b.date));
  const checkIns = [...template.checkIns].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  const adjusted = (id: Id, key: string) => adjustments.get(id)?.get(key) ?? 0;
  checkIns.forEach((checkIn, index) => {
    const start = `${checkIn.date.slice(0, 4)}-01-01`;
    const before = checkIns[index - 1];
    const since = before && before.date >= start ? before.date : null;
    const inYear = sorted.filter((d) => d.date >= start && d.date <= checkIn.date);
    const spreadOver = inYear.filter((d) => since === null || d.date > since);
    if (spreadOver.length === 0) return;
    const vests = template.vests.filter((v) => v.date >= start && v.date <= checkIn.date);
    for (const { name, amount } of checkIn.ytd) {
      const key = lineKey(name);
      let recorded = 0;
      for (const d of inYear) {
        for (const line of versionFor(template, d.date).lines)
          if (lineKey(line.name) === key) recorded += line.amount;
        recorded += adjusted(d.id, key);
      }
      for (const vest of vests)
        for (const line of vest.lines) if (lineKey(line.name) === key) recorded += line.amount;
      const difference = amount - recorded;
      if (difference === 0) continue;
      const share = Math.trunc(difference / spreadOver.length);
      let odd = difference - share * spreadOver.length;
      for (const d of spreadOver) {
        const cent = Math.sign(odd);
        odd -= cent;
        const byLine = adjustments.get(d.id) ?? new Map<string, number>();
        byLine.set(key, (byLine.get(key) ?? 0) + share + cent);
        adjustments.set(d.id, byLine);
      }
    }
  });
  return adjustments;
}

/**
 * The category a deduction has in the template's newest version, else in a share vest;
 * undefined when it's in neither.
 */
function lineSubcategory(template: PaycheckTemplate, key: string): Id | null | undefined {
  for (const version of [...template.versions].reverse())
    for (const line of version.lines) if (lineKey(line.name) === key) return line.subcategoryId;
  for (const vest of template.vests)
    for (const line of vest.lines) if (lineKey(line.name) === key) return line.subcategoryId;
  return undefined;
}

export interface Breakdown {
  /** The deposit plus the deductions. */
  gross: Minor;
  lines: PayLine[];
  /** The deposit. */
  takeHome: Minor;
}

/** One paycheck's gross pay and deductions, check-ins included. */
export function paycheckBreakdown(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'id' | 'amount' | 'date'>,
  adjustments: Adjustments,
): Breakdown {
  const extra = new Map(adjustments.get(t.id) ?? []);
  const lines: PayLine[] = versionFor(template, t.date).lines.map((line) => {
    const key = lineKey(line.name);
    const add = extra.get(key) ?? 0;
    extra.delete(key);
    return add === 0 ? line : { ...line, amount: minor(line.amount + add) };
  });
  for (const [key, add] of extra) {
    const subcategoryId = lineSubcategory(template, key);
    const name = nameOf(template, key);
    if (subcategoryId !== undefined && add !== 0)
      lines.push({ name, amount: minor(add), subcategoryId });
  }
  return { gross: minor(t.amount + total(lines)), lines, takeHome: t.amount };
}

/** A deduction's name as written, from wherever it appears. */
function nameOf(template: PaycheckTemplate, key: string): string {
  const all = [
    ...template.versions.flatMap((v) => v.lines),
    ...template.vests.flatMap((v) => v.lines),
    ...template.checkIns.flatMap((c) => c.ytd),
  ];
  return all.find((line) => lineKey(line.name) === key)?.name ?? key;
}

/** The template a transaction is a paycheck of: the oldest that matches. */
export function templateOf(
  templates: readonly PaycheckTemplate[],
  t: Pick<Transaction, 'amount' | 'merchant'>,
): PaycheckTemplate | null {
  return templates.find((p) => isPaycheck(p, t)) ?? null;
}

export interface WithPaychecks {
  /** What reports add up: each paycheck as gross pay and deductions, plus share vests. */
  flows: Transaction[];
  /** For each flow made from a paycheck or vest: the deposit's id, or null for a vest. */
  sources: Map<Id, Id | null>;
}

/**
 * The transactions reports add up: every paycheck a template matches becomes its gross pay
 * (in the deposit's own category) and its deductions, on the deposit's date and account, and
 * each share vest adds RSU Income and its taxes. Everything else is passed through as it is.
 */
export function withPaychecks(
  transactions: readonly Transaction[],
  templates: readonly PaycheckTemplate[],
  { currency, rsuIncomeId }: { currency: CurrencyCode; rsuIncomeId: Id | null },
): WithPaychecks {
  const sorted = [...templates].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sources = new Map<Id, Id | null>();
  const depositsOf = new Map<Id, Transaction[]>();
  const owner = new Map<Id, PaycheckTemplate>();
  for (const t of transactions) {
    const template = templateOf(sorted, t);
    if (!template) continue;
    owner.set(t.id, template);
    depositsOf.set(template.id, [...(depositsOf.get(template.id) ?? []), t]);
  }
  const adjustmentsOf = new Map(
    sorted.map((p) => [p.id, checkInAdjustments(p, depositsOf.get(p.id) ?? [])] as const),
  );

  const flows: Transaction[] = [];
  for (const t of transactions) {
    const template = owner.get(t.id);
    if (!template) {
      flows.push(t);
      continue;
    }
    const none: Adjustments = new Map();
    const breakdown = paycheckBreakdown(template, t, adjustmentsOf.get(template.id) ?? none);
    const gross = { ...t, id: `${t.id}#gross`, amount: breakdown.gross };
    flows.push(gross);
    sources.set(gross.id, t.id);
    breakdown.lines.forEach((line, i) => {
      const flow = deduction(t, `${t.id}#${String(i)}`, line);
      flows.push(flow);
      sources.set(flow.id, t.id);
    });
  }

  for (const template of sorted) {
    for (const vest of template.vests) {
      const base: Transaction = {
        id: `vest:${template.id}:${vest.id}`,
        householdId: template.householdId,
        accountId: vestAccountId(template.id),
        importId: '',
        date: vest.date,
        amount: minor(total(vest.lines)),
        currency,
        description: SHARE_VEST,
        merchant: SHARE_VEST,
        bankCategory: null,
        subcategoryId: rsuIncomeId,
        categorySource: null,
        oneOff: false,
        note: null,
        dedupKey: '',
        createdAt: template.createdAt,
      };
      flows.push(base);
      sources.set(base.id, null);
      vest.lines.forEach((line, i) => {
        const flow = deduction(base, `${base.id}#${String(i)}`, line);
        flows.push(flow);
        sources.set(flow.id, null);
      });
    }
  }
  return { flows, sources };
}

function deduction(from: Transaction, id: Id, line: PayLine): Transaction {
  return {
    ...from,
    id,
    amount: negate(line.amount),
    description: line.name,
    merchant: line.name,
    subcategoryId: line.subcategoryId,
  };
}

/**
 * The built-in sub-category a deduction most likely belongs in, by its name on the stub:
 * taxes; 401(k) and HSA as saving for retirement; ESPP as brokerage; insurance premiums and
 * FSA as Medical or Insurance (spec P4). Anything else: Miscellaneous, to change.
 */
export function guessLineKey(name: string): string {
  const text = name.toLowerCase();
  if (
    /\btax|withholding|oasdi|medicare|social security|fica|\bsdi\b|family leave|\bpfl\b|\bsui\b/.test(
      text,
    )
  )
    return 'taxes';
  if (/espp|stock purchase/.test(text)) return 'brokerage';
  if (/401|403|457|retire|pension|\bhsa\b|health savings/.test(text)) return 'retirement';
  if (/medical|dental|vision|\bfsa\b|flexible spending|health/.test(text)) return 'medical';
  if (/life|ad&d|disability|insurance|accident|legal/.test(text)) return 'insurance';
  return 'miscellaneous';
}
