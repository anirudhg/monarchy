import { merchantKey } from './merchantKey';
import { minor, negate, type CurrencyCode, type Minor } from './money';
import type { Id, IsoDate, IsoDateTime, Transaction } from './model';

/**
 * Paycheck breakdown (spec P1–P4, decision 0029). A template, typed once from a regular pay
 * stub, says what a paycheck's gross pay, taxes, 401(k), HSA and ESPP are; the rest of what's
 * taken out is benefits. In reports, each deposit it matches shows as gross pay in and each of
 * those out. The amounts come from the template, the same every paycheck, and gross pay is the
 * deposit plus them, so cash always matches the bank to the cent. A year-to-date check-in spreads
 * what the template missed over the paychecks since the last one, and counts the taxes paid in
 * shares. The app never calculates tax.
 */

/** What's typed from a stub, each as the amounts added up: an ESPP refund is negative. */
export const TOTALS = ['taxes', 'retirement', 'healthSavings', 'espp'] as const;
export type Total = (typeof TOTALS)[number];
/** Everything taken out of gross pay: the totals, and benefits (the rest). */
export type Deduction = Total | 'benefits';
export const DEDUCTIONS: readonly Deduction[] = [...TOTALS, 'benefits'];

/** What each is called on screen. */
export const DEDUCTION_NAME: Record<Deduction, string> = {
  taxes: 'Taxes',
  retirement: '401(k)',
  healthSavings: 'HSA',
  espp: 'ESPP',
  benefits: 'Benefits',
};

/**
 * The built-in sub-category each goes to, by key: ESPP goes against Equity, so Equity is share
 * sales minus what ESPP took from pay; benefits (premiums, life insurance, FSA) are a cost.
 */
export const DEDUCTION_KEY: Record<Deduction, string> = {
  taxes: 'taxes',
  retirement: 'retirement',
  healthSavings: 'health-savings',
  espp: 'rsu-income',
  benefits: 'insurance',
};

/** Each deduction's sub-category in a household: null when it was deleted. */
/** Where each deduction goes, and gross pay of a deposit that's uncategorized: Paychecks. */
export type DeductionSubcategories = Record<Deduction | 'gross', Id | null>;

export function deductionSubcategories(
  subcategories: readonly { id: Id; key: string | null }[],
): DeductionSubcategories {
  const byKey = (key: string) => subcategories.find((s) => s.key === key)?.id ?? null;
  return {
    gross: byKey('paychecks'),
    taxes: byKey(DEDUCTION_KEY.taxes),
    retirement: byKey(DEDUCTION_KEY.retirement),
    healthSavings: byKey(DEDUCTION_KEY.healthSavings),
    espp: byKey(DEDUCTION_KEY.espp),
    benefits: byKey(DEDUCTION_KEY.benefits),
  };
}

export type Parts = Record<Total, Minor[]>;

export function noParts(): Parts {
  return { taxes: [], retirement: [], healthSavings: [], espp: [] };
}

/** The template from a date on. An update adds a version, so older paychecks keep theirs. */
export interface PayVersion {
  from: IsoDate;
  gross: Minor;
  /** The deposit it was typed against. */
  takeHome: Minor;
  parts: Parts;
}

/** Year-to-date totals from a regular stub. A total left empty isn't checked. */
export interface CheckIn {
  id: Id;
  date: IsoDate;
  ytd: Partial<Record<Total, Minor>>;
  /** The stub's Restrictive (shares vested) and its offset, year to date: null if left empty. */
  restrictive: Minor | null;
  offset: Minor | null;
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
  checkIns: CheckIn[];
  createdAt: IsoDateTime;
}

/** The merchant shown for taxes paid in shares. */
export const SHARE_TAXES = 'Shares for taxes';

/** The account id given to taxes paid in shares, which reach no bank account. */
export function vestAccountId(templateId: Id): string {
  return `paycheck:${templateId}`;
}

export function total(amounts: readonly Minor[]): Minor {
  return minor(amounts.reduce((sum, a) => sum + a, 0));
}

/** One version's amount for each deduction. */
export function amountsOf(version: PayVersion): Record<Deduction, Minor> {
  return {
    taxes: total(version.parts.taxes),
    retirement: total(version.parts.retirement),
    healthSavings: total(version.parts.healthSavings),
    espp: total(version.parts.espp),
    benefits: benefits(version),
  };
}

/** What's left once take home and the totals come out of gross pay. */
export function benefits(version: PayVersion): Minor {
  const typed = TOTALS.reduce((sum, key) => sum + total(version.parts[key]), 0);
  return minor(version.gross - typed - version.takeHome);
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

/** The template a transaction is a paycheck of: the oldest that matches. */
export function templateOf(
  templates: readonly PaycheckTemplate[],
  t: Pick<Transaction, 'amount' | 'merchant'>,
): PaycheckTemplate | null {
  return templates.find((p) => isPaycheck(p, t)) ?? null;
}

/** Words a bank uses for a paycheck deposit. */
const PAYROLL = /\b(?:payroll|payrl|direct dep(?:osit)?|salary)\b/i;

const newestFirst = (a: Transaction, b: Transaction) =>
  b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/**
 * Deposits that look like paychecks with nothing set up for them: in Paychecks (its id, if it
 * still exists), or saying payroll. Newest first. While there are any, set-up is offered.
 */
export function paycheckOffers(
  transactions: readonly Transaction[],
  templates: readonly PaycheckTemplate[],
  paychecksId: Id | null,
): Transaction[] {
  return transactions
    .filter(
      (t) =>
        t.amount > 0 &&
        !templateOf(templates, t) &&
        ((paychecksId !== null && t.subcategoryId === paychecksId) || PAYROLL.test(t.description)),
    )
    .sort(newestFirst);
}

/**
 * Deposits a set-up can start from, newest first: an update, the template's own; a new one,
 * deposits that look like paychecks, then any other money in nothing's set up for.
 */
export function setupDeposits(
  transactions: readonly Transaction[],
  templates: readonly PaycheckTemplate[],
  template: PaycheckTemplate | null,
  paychecksId: Id | null,
): Transaction[] {
  if (template) return transactions.filter((t) => isPaycheck(template, t)).sort(newestFirst);
  const likely = paycheckOffers(transactions, templates, paychecksId);
  const picked = new Set(likely.map((t) => t.id));
  const rest = transactions
    .filter((t) => t.amount > 0 && !picked.has(t.id) && !templateOf(templates, t))
    .sort(newestFirst);
  return [...likely, ...rest];
}

/** The deposit minus the template's take home: positive when more came in. */
export function paycheckDifference(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'amount' | 'date'>,
): Minor {
  return minor(t.amount - versionFor(template, t.date).takeHome);
}

/**
 * Whether a deposit is more than 1% off the template: a real change (Social Security's cap
 * reached, new benefits), worth an "update?" note. Smaller differences go into gross pay.
 */
export function needsUpdate(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'amount' | 'date'>,
): boolean {
  const expected = versionFor(template, t.date).takeHome;
  return Math.abs(t.amount - expected) * 100 > Math.abs(expected);
}

/** Restrictive minus its offset: the taxes paid in shares so far that year. */
function withheld(checkIn: CheckIn): number | null {
  return checkIn.restrictive === null || checkIn.offset === null
    ? null
    : checkIn.restrictive - checkIn.offset;
}

const byDate = (checkIns: readonly CheckIn[]) =>
  [...checkIns].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

/** Taxes paid in shares since the check-in before, at each check-in that says. */
export function shareTaxes(template: PaycheckTemplate): { date: IsoDate; amount: Minor }[] {
  const found: { date: IsoDate; amount: Minor }[] = [];
  let year = '';
  let before = 0;
  for (const checkIn of byDate(template.checkIns)) {
    const sofar = withheld(checkIn);
    if (sofar === null) continue;
    if (checkIn.date.slice(0, 4) !== year) {
      year = checkIn.date.slice(0, 4);
      before = 0;
    }
    if (sofar !== before) found.push({ date: checkIn.date, amount: minor(sofar - before) });
    before = sofar;
  }
  return found;
}

/** Per paycheck: what check-ins add to the template's amount for each total. */
export type Adjustments = Map<Id, Partial<Record<Total, number>>>;

interface Spread {
  adjustments: Adjustments;
  /** The last check-in's: how many paychecks it spread over, and each total's difference. */
  last: { paychecks: number; differences: Partial<Record<Total, number>> } | null;
}

function spread(
  template: PaycheckTemplate,
  deposits: readonly Pick<Transaction, 'id' | 'date'>[],
  checkIns: readonly CheckIn[],
): Spread {
  const adjustments: Adjustments = new Map();
  const sorted = [...deposits].sort((a, b) => a.date.localeCompare(b.date));
  const ordered = byDate(checkIns);
  let last: Spread['last'] = null;
  for (const [index, checkIn] of ordered.entries()) {
    const start = `${checkIn.date.slice(0, 4)}-01-01`;
    const before = ordered[index - 1];
    const since = before && before.date >= start ? before.date : null;
    const inYear = sorted.filter((d) => d.date >= start && d.date <= checkIn.date);
    const spreadOver = inYear.filter((d) => since === null || d.date > since);
    const differences: Partial<Record<Total, number>> = {};
    last = { paychecks: spreadOver.length, differences };
    for (const key of TOTALS) {
      const stub = checkIn.ytd[key];
      if (stub === undefined) continue;
      // The stub's taxes include those paid in shares, which aren't on a paycheck.
      const fromPay = key === 'taxes' ? stub - (withheld(checkIn) ?? 0) : stub;
      let recorded = 0;
      for (const d of inYear) {
        recorded += total(versionFor(template, d.date).parts[key]);
        recorded += adjustments.get(d.id)?.[key] ?? 0;
      }
      const difference = fromPay - recorded;
      if (difference === 0 || spreadOver.length === 0) continue;
      differences[key] = difference;
      const share = Math.trunc(difference / spreadOver.length);
      let odd = difference - share * spreadOver.length;
      for (const d of spreadOver) {
        const cent = Math.sign(odd);
        odd -= cent;
        const byTotal = adjustments.get(d.id) ?? {};
        byTotal[key] = (byTotal[key] ?? 0) + share + cent;
        adjustments.set(d.id, byTotal);
      }
    }
  }
  return { adjustments, last };
}

/**
 * Spreads each check-in's differences over the paychecks since the one before it that year
 * (since January 1 for the first), in cents, the earliest paychecks taking any odd cent. What's
 * recorded counts the template and earlier check-ins, so the year to date matches the stub at
 * each check-in.
 */
export function checkInAdjustments(
  template: PaycheckTemplate,
  deposits: readonly Pick<Transaction, 'id' | 'date'>[],
): Adjustments {
  return spread(template, deposits, template.checkIns).adjustments;
}

/** What saving a check-in would change: before it's saved, for the review. */
export function checkInChanges(
  template: PaycheckTemplate,
  deposits: readonly Pick<Transaction, 'id' | 'date'>[],
  draft: CheckIn,
): { paychecks: number; differences: Partial<Record<Total, number>>; shareTaxes: number } {
  // As the last check-in so far: the ones after it are left out.
  const checkIns = [
    ...template.checkIns.filter((c) => c.id !== draft.id && c.date <= draft.date),
    draft,
  ];
  const { last } = spread(template, deposits, checkIns);
  const shares = shareTaxes({ ...template, checkIns }).find((s) => s.date === draft.date);
  return {
    paychecks: last?.paychecks ?? 0,
    differences: last?.differences ?? {},
    shareTaxes: shares?.amount ?? 0,
  };
}

export interface BreakdownLine {
  deduction: Deduction;
  name: string;
  amount: Minor;
  subcategoryId: Id | null;
}

export interface Breakdown {
  /** The deposit plus the deductions. */
  gross: Minor;
  /** In order, leaving out any that are $0. */
  lines: BreakdownLine[];
  /** The deposit. */
  takeHome: Minor;
}

/** One paycheck's gross pay and deductions, check-ins included. */
export function paycheckBreakdown(
  template: PaycheckTemplate,
  t: Pick<Transaction, 'id' | 'amount' | 'date'>,
  adjustments: Adjustments,
  subcategories: DeductionSubcategories,
): Breakdown {
  const amounts = amountsOf(versionFor(template, t.date));
  const added = adjustments.get(t.id) ?? {};
  const lines: BreakdownLine[] = [];
  for (const deduction of DEDUCTIONS) {
    const extra = deduction === 'benefits' ? 0 : (added[deduction] ?? 0);
    const amount = amounts[deduction] + extra;
    if (amount === 0) continue;
    lines.push({
      deduction,
      name: DEDUCTION_NAME[deduction],
      amount: minor(amount),
      subcategoryId: subcategories[deduction],
    });
  }
  const out = lines.reduce((sum, line) => sum + line.amount, 0);
  return { gross: minor(t.amount + out), lines, takeHome: t.amount };
}

export interface WithPaychecks {
  /** What reports add up: each paycheck as gross pay and deductions, plus share taxes. */
  flows: Transaction[];
  /** For each flow made from a paycheck or share taxes: the deposit's id, or null. */
  sources: Map<Id, Id | null>;
}

/**
 * The transactions reports add up: every paycheck a template matches becomes its gross pay
 * (in the deposit's own category) and its deductions, on the deposit's date and account, and
 * the taxes paid in shares add Equity and Taxes at the check-in that found them. Everything
 * else is passed through as it is.
 */
export function withPaychecks(
  transactions: readonly Transaction[],
  templates: readonly PaycheckTemplate[],
  { currency, subcategories }: { currency: CurrencyCode; subcategories: DeductionSubcategories },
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
  const none: Adjustments = new Map();
  for (const t of transactions) {
    const template = owner.get(t.id);
    if (!template) {
      flows.push(t);
      continue;
    }
    const breakdown = paycheckBreakdown(
      template,
      t,
      adjustmentsOf.get(template.id) ?? none,
      subcategories,
    );
    const gross = {
      ...t,
      id: `${t.id}#gross`,
      amount: breakdown.gross,
      subcategoryId: t.subcategoryId ?? subcategories.gross,
    };
    flows.push(gross);
    sources.set(gross.id, t.id);
    for (const line of breakdown.lines) {
      const flow = deduction(
        t,
        `${t.id}#${line.deduction}`,
        line.name,
        line.amount,
        line.subcategoryId,
      );
      flows.push(flow);
      sources.set(flow.id, t.id);
    }
  }

  for (const template of sorted) {
    for (const { date, amount } of shareTaxes(template)) {
      const income: Transaction = {
        id: `shares:${template.id}:${date}`,
        householdId: template.householdId,
        accountId: vestAccountId(template.id),
        importId: '',
        date,
        amount,
        currency,
        description: SHARE_TAXES,
        merchant: SHARE_TAXES,
        bankCategory: null,
        subcategoryId: subcategories.espp,
        categorySource: null,
        oneOff: false,
        note: null,
        dedupKey: '',
        createdAt: template.createdAt,
      };
      const taxes = deduction(
        income,
        `${income.id}#taxes`,
        DEDUCTION_NAME.taxes,
        amount,
        subcategories.taxes,
      );
      flows.push(income, taxes);
      sources.set(income.id, null);
      sources.set(taxes.id, null);
    }
  }
  return { flows, sources };
}

function deduction(
  from: Transaction,
  id: Id,
  name: string,
  amount: Minor,
  subcategoryId: Id | null,
): Transaction {
  return {
    ...from,
    id,
    amount: negate(amount),
    description: name,
    merchant: name,
    subcategoryId,
  };
}
