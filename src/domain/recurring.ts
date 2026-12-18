import { merchantKey } from './merchantKey';
import type { Id, IsoDate, Transaction } from './model';
import { abs, minor, type Minor } from './money';

/** What finding recurring charges needs of a transaction. */
export type Charge = Pick<
  Transaction,
  'id' | 'merchant' | 'date' | 'amount' | 'subcategoryId' | 'accountId'
>;

export type Every = 'week' | 'twoWeeks' | 'month' | 'year';

/** Charges on a schedule from one merchant, at one amount if it bills several (decision 0021). */
export interface Recurring {
  /**
   * As answers are kept: the merchant key, or "<merchant key>#<cents>" for one of several
   * amounts at the same merchant.
   */
  key: string;
  /** The merchant's name on its latest charge. */
  merchant: string;
  every: Every;
  /** Positive. The latest charge if steady; the average over the last 12 months if not. */
  amount: Minor;
  /** Every charge the same, apart from one price change. */
  steady: boolean;
  /** Smallest and largest charge, for one that isn't steady. */
  range: [Minor, Minor] | null;
  /** The price before a change, and the last month it was charged. */
  previous: { amount: Minor; until: string } | null;
  first: IsoDate;
  last: IsoDate;
  next: IsoDate;
  /** Its charge is well past due, going by what's been imported. */
  stopped: boolean;
  /** Net of what's paid back. */
  perMonth: Minor;
  perYear: Minor;
  /** Positive: what a card credit paid back of its latest charge; 0 if none. */
  back: Minor;
  /** Credits that paid its charges back. */
  creditIds: Id[];
  /** Three or more charges whose amounts don't swing a lot: listed without asking. */
  clear: boolean;
  /** The latest charge's sub-category, which files it under a category. */
  subcategoryId: Id | null;
  /** Accounts it's charged to, the latest charge's first. */
  accountIds: Id[];
  transactionIds: Id[];
}

const DAY = 86_400_000;

interface Schedule {
  every: Every;
  /** Days between charges that fit, a few days either way. */
  min: number;
  max: number;
  /** Days past due that count as stopped. */
  late: number;
  perYear: number;
}

const SCHEDULES: readonly Schedule[] = [
  { every: 'week', min: 5, max: 9, late: 7, perYear: 52 },
  { every: 'twoWeeks', min: 12, max: 16, late: 10, perYear: 26 },
  { every: 'month', min: 24, max: 38, late: 10, perYear: 12 },
  { every: 'year', min: 350, max: 380, late: 30, perYear: 1 },
];

/** A changed price counts within 1%; amounts that swing to more than double are asked about. */
const SAME = 0.01;
const SWING = 2;
/** Charges each price must hold for, when it changes more than once. */
const HELD = 3;
/** Matching latest charges that settle a price: two, or three for a bill. */
const SETTLED = 2;
const BILL_SETTLED = 3;
/** A credit pays a charge back from this many days before it to this many after. */
const CREDIT_BEFORE = 2;
const CREDIT_AFTER = 10;
/** For one you said is recurring: how loosely its gaps may fit. */
const LOOSE = 0.3;

const time = (date: IsoDate) => Date.parse(`${date}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const cents = (c: Charge | undefined): number => (c ? abs(c.amount) : 0);
const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * SAME;

function nextDate(last: IsoDate, every: Every): IsoDate {
  if (every === 'week') return iso(time(last) + 7 * DAY);
  if (every === 'twoWeeks') return iso(time(last) + 14 * DAY);
  const [y, m, d] = last.split('-').map(Number) as [number, number, number];
  const months = every === 'month' ? 1 : 12;
  const end = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + months, Math.min(d, end)));
}

/** Days between charges, oldest first. */
function gapsOf(charges: readonly Charge[]): number[] {
  return charges
    .slice(1)
    .map((c, i) => Math.round((time(c.date) - time(charges[i]?.date ?? c.date)) / DAY));
}

/**
 * The schedule these charges (oldest first) keep: every gap fits it, or is two or three of it
 * where a charge was missed, and misses are occasional (one in four gaps at most).
 */
function scheduleOf(charges: readonly Charge[]): Schedule | undefined {
  const gaps = gapsOf(charges);
  if (gaps.length === 0) return undefined;
  return SCHEDULES.find((s) => {
    let misses = 0;
    for (const g of gaps) {
      if (g >= s.min && g <= s.max) continue;
      const missed = s.every !== 'year' && [2, 3].some((k) => g >= k * s.min && g <= k * s.max);
      if (!missed) return false;
      misses += 1;
    }
    return misses <= Math.floor((gaps.length + 1) / 4);
  });
}

/** For one you said is recurring: the schedule most of its gaps loosely fit. */
function looseScheduleOf(charges: readonly Charge[]): Schedule | undefined {
  const gaps = gapsOf(charges);
  let best: { schedule: Schedule; fit: number } | undefined;
  for (const s of SCHEDULES) {
    const fit = gaps.filter((g) => g >= s.min * (1 - LOOSE) && g <= s.max * (1 + LOOSE)).length;
    if (fit * 2 >= gaps.length && fit > 0 && (!best || fit > best.fit)) best = { schedule: s, fit };
  }
  return best?.schedule;
}

/**
 * Where the price last changed for good, if it has one price now. It does once its latest
 * charges match: the last two, or the last three for a bill (which varies by nature). Short of
 * that, one change is allowed, as are more (rent or a mortgage going up each year) if each price
 * held for at least three charges before the next; but not for a bill.
 */
function priceChange(amounts: readonly number[], bill: boolean): { at: number } | null | 'varies' {
  const starts: number[] = [];
  for (let i = 1; i < amounts.length; i += 1)
    if (!same(amounts[i] ?? 0, amounts[i - 1] ?? 0)) starts.push(i);
  const at = starts.at(-1);
  if (at === undefined) return null;
  if (amounts.length - at >= (bill ? BILL_SETTLED : SETTLED)) return { at };
  if (bill) return 'varies';
  if (starts.length === 1) return { at };
  const held = [0, ...starts].every((start, i) => (starts[i] ?? amounts.length) - start >= HELD);
  return held ? { at } : 'varies';
}

/** A gap this long (four months) is a break: a schedule can start again after it. */
const BREAK_DAYS = 120;

/**
 * For charges that keep no schedule as a whole: the schedule of those since the last long break
 * (one old charge a year before the rest), three at least, and for a bill through extra charges.
 */
function sinceBreak(
  charges: readonly Charge[],
  bill: boolean,
): { schedule: Schedule; kept: Charge[] } | undefined {
  const gaps = gapsOf(charges);
  const cut = gaps.findLastIndex((g) => g > BREAK_DAYS) + 1;
  const recent = charges.slice(cut);
  const schedule = cut > 0 && recent.length >= 3 ? scheduleOf(recent) : undefined;
  if (schedule) return { schedule, kept: recent };
  return bill ? billScheduleOf(recent) : undefined;
}

/**
 * A bill's schedule through extra charges (a second bill one month): charges too soon after the
 * one before are set aside, one in four at most. The charges that keep it, oldest first.
 */
function billScheduleOf(
  charges: readonly Charge[],
): { schedule: Schedule; kept: Charge[] } | undefined {
  for (const s of SCHEDULES) {
    const kept: Charge[] = [];
    for (const c of charges) {
      const last = kept.at(-1);
      if (!last || (time(c.date) - time(last.date)) / DAY >= s.min) kept.push(c);
    }
    const extras = charges.length - kept.length;
    if (kept.length < 3 || extras > Math.floor(kept.length / 4)) continue;
    if (scheduleOf(kept)?.every === s.every) return { schedule: s, kept };
  }
  return undefined;
}

function describe(
  key: string,
  charges: readonly Charge[],
  schedule: Schedule,
  asOf: IsoDate,
  bill: boolean,
): Recurring {
  const amounts = charges.map(cents);
  const change = priceChange(amounts, bill);
  const steady = change !== 'varies';
  const latest = charges.at(-1) ?? charges[0];
  if (!latest) throw new Error('No charges');
  const yearAgo = iso(time(latest.date) - 365 * DAY);
  const recent = amounts.filter((_, i) => (charges[i]?.date ?? '') > yearAgo);
  const amount = steady
    ? cents(latest)
    : Math.round(recent.reduce((s, a) => s + a, 0) / recent.length);
  const before = change !== null && change !== 'varies' ? charges[change.at - 1] : undefined;
  const next = nextDate(latest.date, schedule.every);
  const perYear = amount * schedule.perYear;
  // Reduce, not a spread: Safari throws past 65,536 arguments (audit F3).
  const most = amounts.reduce((a, b) => Math.max(a, b));
  const least = amounts.reduce((a, b) => Math.min(a, b));
  const swingsALot = !steady && most > least * SWING;
  return {
    key,
    merchant: latest.merchant,
    every: schedule.every,
    amount: minor(amount),
    steady,
    range: steady ? null : [minor(least), minor(most)],
    previous: before ? { amount: minor(cents(before)), until: before.date.slice(0, 7) } : null,
    first: charges[0]?.date ?? latest.date,
    last: latest.date,
    next,
    stopped: time(next) + schedule.late * DAY < time(asOf),
    perMonth: minor(Math.round(perYear / 12)),
    perYear: minor(perYear),
    back: minor(0),
    creditIds: [],
    // A bill swings by nature (power in winter and summer), so that's no reason to ask.
    clear: charges.length >= 3 && (bill || !swingsALot),
    subcategoryId: latest.subcategoryId,
    accountIds: [...new Set(charges.map((c) => c.accountId).reverse())],
    transactionIds: charges.map((c) => c.id),
  };
}

interface Options {
  today: IsoDate;
  /** What you said, by key (see Recurring.key): true is recurring, false is not. */
  answers: ReadonlyMap<string, boolean>;
  /** Sub-categories under Bills & Utilities: a merchant whose latest charge is in one bills. */
  bills?: ReadonlySet<Id>;
}

/** Money out, by merchant key, oldest first. */
function byMerchant(transactions: readonly Charge[]): Map<string, Charge[]> {
  const groups = new Map<string, Charge[]>();
  for (const t of [...transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.amount >= 0) continue;
    const key = merchantKey(t.merchant);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return groups;
}

/** Each amount at a merchant (within 1%), with its charges, in the order first charged. */
function byAmount(charges: readonly Charge[]): Charge[][] {
  const groups: Charge[][] = [];
  for (const c of charges) {
    const group = groups.find((g) => same(cents(g[0]), cents(c)));
    if (group) group.push(c);
    else groups.push([c]);
  }
  return groups;
}

/**
 * A merchant's charges split into what each subscription charged: each amount, joined to an
 * amount that stopped just before it on the same schedule, as the same one with a new price.
 */
function streamsOf(charges: readonly Charge[]): Charge[][] {
  const streams: Charge[][] = [];
  for (const group of byAmount(charges)) {
    const start = group[0]?.date ?? '';
    const into = streams.find((stream) => {
      const schedule = stream.length >= 2 ? scheduleOf(stream) : undefined;
      return (
        schedule !== undefined &&
        (stream.at(-1)?.date ?? '') < start &&
        scheduleOf([...stream, ...group])?.every === schedule.every
      );
    });
    if (into) into.push(...group);
    else streams.push([...group]);
  }
  return streams;
}

/** Enough charges to list or ask about: three, or two a year apart. */
function strictScheduleOf(charges: readonly Charge[]): Schedule | undefined {
  const schedule = charges.length >= 2 ? scheduleOf(charges) : undefined;
  return charges.length >= 3 || schedule?.every === 'year' ? schedule : undefined;
}

/** What's been imported up to: statements not imported yet don't stop anything. */
const asOfIn = (transactions: readonly Charge[], today: IsoDate) => {
  const latest = transactions.reduce((max, t) => (t.date > max ? t.date : max), '');
  return latest < today ? latest : today;
};

/** Each recurring charge found, listed or not. */
function foundIn(
  transactions: readonly Charge[],
  answers: ReadonlyMap<string, boolean>,
  asOf: IsoDate,
  bills: ReadonlySet<Id>,
): Recurring[] {
  const found: Recurring[] = [];
  for (const [key, charges] of byMerchant(transactions)) {
    if (answers.get(key) === false || charges.length < 2) continue;
    const latestSub = charges.at(-1)?.subcategoryId;
    const bill = latestSub !== null && latestSub !== undefined && bills.has(latestSub);
    // Each amount on its own, as what each subscription charged.
    const parts: Recurring[] = [];
    for (const stream of streamsOf(charges)) {
      const partKey = partKeyOf(key, stream);
      if (answers.get(partKey) === false) continue;
      const fits =
        strictScheduleOf(stream) ??
        (answers.get(partKey) === true && stream.length >= 2 ? looseScheduleOf(stream) : undefined);
      if (fits) parts.push(describe(partKey, stream, fits, asOf, bill));
    }
    // All its charges as one, unless they're two or more subscriptions: two monthly ones half a
    // month apart aren't one every two weeks.
    const schedule = parts.length < 2 ? scheduleOf(charges) : undefined;
    const loose =
      parts.length === 0 && answers.get(key) === true ? looseScheduleOf(charges) : undefined;
    const whole = schedule ?? loose;
    const since = !whole && parts.length < 2 ? sinceBreak(charges, bill) : undefined;
    if (whole) found.push(describe(key, charges, whole, asOf, bill));
    else if (since) found.push(describe(key, since.kept, since.schedule, asOf, bill));
    else found.push(...parts);
  }
  return found.sort((a, b) => b.perYear - a.perYear);
}

/**
 * Card credits that pay a charge back: money in on the same account, from two days before it
 * to ten after, for the same amount (within 1%, which pays it in full), or for less from the same
 * merchant. Each credit pays back one charge. It's paid back only when credits paid its latest
 * two charges, or its second and third newest (the latest's may not have come yet): money in
 * that happens to match one charge doesn't count, and is left for others. `back` is what the
 * newer of those two got, and the yearly cost is net of it.
 */
function withCredits(found: readonly Recurring[], transactions: readonly Charge[]): Recurring[] {
  const credits = transactions
    .filter((t) => t.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const used = new Set<Id>();
  return found.map((item) => {
    const taken = new Set<Id>();
    const creditIds: Id[] = [];
    const paid = new Map<Id, number>();
    const full = new Set<Id>();
    for (const id of item.transactionIds) {
      const c = byId.get(id);
      if (!c) continue;
      const from = iso(time(c.date) - CREDIT_BEFORE * DAY);
      const to = iso(time(c.date) + CREDIT_AFTER * DAY);
      const match = credits.find(
        (k) =>
          !used.has(k.id) &&
          !taken.has(k.id) &&
          k.accountId === c.accountId &&
          k.date >= from &&
          k.date <= to &&
          (same(cents(k), cents(c)) ||
            (merchantKey(k.merchant) === merchantKey(c.merchant) && cents(k) < cents(c))),
      );
      if (!match) continue;
      taken.add(match.id);
      creditIds.push(match.id);
      // Within 1% pays it in full.
      paid.set(c.id, same(cents(match), cents(c)) ? cents(c) : Math.min(cents(match), cents(c)));
      if (same(cents(match), cents(c))) full.add(c.id);
    }
    const newest = [...item.transactionIds].reverse();
    const pair = [0, 1]
      .map((i) => [newest[i], newest[i + 1]])
      .find(([a, b]) => a !== undefined && b !== undefined && paid.has(a) && paid.has(b));
    const [newer, older] = pair ?? [];
    if (newer === undefined || older === undefined) return item;
    // Both paid in full: it's reimbursed, whatever the amount (an average, say).
    const back = full.has(newer) && full.has(older) ? item.amount : (paid.get(newer) ?? 0);
    for (const id of taken) used.add(id);
    const times = SCHEDULES.find((s) => s.every === item.every)?.perYear ?? 0;
    const perYear = Math.max(0, item.amount - back) * times;
    return {
      ...item,
      back: minor(back),
      creditIds,
      perYear: minor(perYear),
      perMonth: minor(Math.round(perYear / 12)),
    };
  });
}

/** "<merchant key>#<cents>", by the amount it was first charged. */
const partKeyOf = (key: string, stream: readonly Charge[]) => `${key}#${String(cents(stream[0]))}`;

const listed = (r: Recurring, answers: ReadonlyMap<string, boolean>) =>
  r.clear || answers.get(r.key) === true;

/**
 * Merchants that charge on a schedule: weekly, every two weeks, monthly or yearly, a few days
 * either way, allowing an occasional missed charge. Where a merchant's charges don't keep one
 * schedule (it bills several subscriptions, or has other purchases too), each amount charged
 * three or more times is tried on its own. One you said is recurring is listed on a looser
 * fit. `items` are listed: clear ones and those you said are recurring. `ask` are the rest,
 * not stopped and not yet answered. Both are largest per year first. "Stopped" goes by the
 * latest transaction imported, so statements not imported yet don't stop anything.
 */
export function findRecurring(
  transactions: readonly Charge[],
  { today, answers, bills = new Set() }: Options,
): { items: Recurring[]; ask: Recurring[] } {
  const asOf = asOfIn(transactions, today);
  const found = withCredits(foundIn(transactions, answers, asOf, bills), transactions).sort(
    (a, b) => b.perYear - a.perYear,
  );
  return {
    items: found.filter((r) => listed(r, answers)),
    ask: found.filter((r) => !listed(r, answers) && !answers.has(r.key) && !r.stopped),
  };
}

/** One of several amounts at a merchant, and whether it's in Recurring. */
export interface RecurringPart {
  key: string;
  /** Positive: its latest charge. */
  amount: Minor;
  count: number;
  /** Its schedule, if found. */
  every: Every | null;
  status: 'listed' | 'asked' | 'stopped' | 'notRecurring' | 'notFound';
  /** Make recurring would find a schedule for it. */
  canMake: boolean;
}

/** Why a merchant is or isn't in Recurring. */
export type Why =
  | { reason: 'listed' }
  | { reason: 'asked' }
  | { reason: 'stopped'; last: IsoDate }
  | { reason: 'notRecurring' }
  | { reason: 'tooFew'; count: number }
  /** Days between charges, oldest first. */
  | { reason: 'uneven'; gaps: number[] }
  /** Each amount and how many times it was charged, most first; none charged twice. */
  | { reason: 'amounts'; counts: [Minor, number][] }
  /** Amounts charged more than once, most charges first; `others`: charges at other amounts. */
  | { reason: 'parts'; parts: RecurringPart[]; others: number };

/**
 * For checking on the phone why a merchant isn't listed, without sharing its charges: the
 * reason, its charges (newest first), and whether "Make recurring" would find a schedule.
 * At a merchant with several amounts, each amount charged more than once is checked on its own.
 */
export function explainRecurring(
  transactions: readonly Charge[],
  merchant: string,
  { today, answers, bills = new Set() }: Options,
): { why: Why; charges: Charge[]; canMake: boolean } {
  const key = merchantKey(merchant);
  const charges = byMerchant(transactions).get(key) ?? [];
  const newestFirst = [...charges].reverse();
  const canMake = charges.length >= 2 && looseScheduleOf(charges) !== undefined;
  const result = (why: Why) => ({ why, charges: newestFirst, canMake });

  if (answers.get(key) === false) return result({ reason: 'notRecurring' });
  const found = foundIn(charges, answers, asOfIn(transactions, today), bills);
  const status = (r: Recurring) =>
    r.stopped ? 'stopped' : listed(r, answers) ? 'listed' : 'asked';
  const whole = found.find((r) => r.key === key);
  if (whole) {
    const s = status(whole);
    return result(s === 'stopped' ? { reason: s, last: whole.last } : { reason: s });
  }
  if (charges.length < 2) return result({ reason: 'tooFew', count: charges.length });

  const streams = streamsOf(charges);
  if (streams.length === 1) return result({ reason: 'uneven', gaps: gapsOf(charges) });
  const repeated = streams.filter((stream) => stream.length >= 2);
  if (repeated.length === 0) {
    const counts = streams
      .map((stream): [Minor, number] => [minor(cents(stream[0])), 1])
      .sort((a, b) => b[0] - a[0]);
    return result({ reason: 'amounts', counts });
  }
  const parts = repeated
    .map((stream): RecurringPart => {
      const partKey = partKeyOf(key, stream);
      const r = found.find((f) => f.key === partKey);
      const said = answers.get(partKey) === false;
      return {
        key: partKey,
        amount: minor(cents(stream.at(-1))),
        count: stream.length,
        every: r?.every ?? null,
        status: said ? 'notRecurring' : r ? status(r) : 'notFound',
        canMake: (said || !r) && looseScheduleOf(stream) !== undefined,
      };
    })
    .sort((a, b) => b.count - a.count || b.amount - a.amount);
  const others = charges.length - repeated.reduce((sum, stream) => sum + stream.length, 0);
  return result({ reason: 'parts', parts, others });
}

/**
 * Each charge due from `from` to `to` (inclusive), oldest first: a weekly one once a week,
 * a late one from its next date after `from`. Stopped ones aren't due.
 */
export function dueBetween(
  items: readonly Recurring[],
  from: IsoDate,
  to: IsoDate,
): { date: IsoDate; item: Recurring }[] {
  const due: { date: IsoDate; item: Recurring }[] = [];
  for (const item of items) {
    if (item.stopped) continue;
    for (let date = item.next; date <= to; date = nextDate(date, item.every))
      if (date >= from) due.push({ date, item });
  }
  return due.sort((a, b) => a.date.localeCompare(b.date) || b.item.perYear - a.item.perYear);
}

/** What the charges due cost, after what's paid back: as Per month counts them. */
export function dueTotal(due: readonly { item: Recurring }[]): Minor {
  return minor(due.reduce((sum, { item }) => sum + Math.max(0, item.amount - item.back), 0));
}

/** Sub-categories under Bills & Utilities (by its key, so a rename keeps it): bills that vary. */
export function billSubcategories(
  tree: readonly {
    category: { key: string | null };
    subcategories: readonly { id: Id }[];
  }[],
): Set<Id> {
  return new Set(
    tree
      .filter(({ category }) => category.key === 'bills-utilities')
      .flatMap(({ subcategories }) => subcategories.map((s) => s.id)),
  );
}
