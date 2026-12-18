import type { CategoryKind, CategorySource, Id, Rule, RuleCriteria, Transaction } from './model';

/**
 * Rules: matching, which rule wins, and what saving or editing one would
 * change. Pure: the UI shows these summaries and storage applies the changes.
 * Design: docs/decisions/0011-rules.md.
 */

/** The parts of a transaction rules look at. */
export type RuleTarget = Pick<
  Transaction,
  | 'id'
  | 'merchant'
  | 'description'
  | 'amount'
  | 'date'
  | 'subcategoryId'
  | 'categorySource'
  | 'tagIds'
>;

/** A transaction's new category. */
export interface CategoryChange {
  transactionId: Id;
  subcategoryId: Id | null;
  source: CategorySource | null;
}

/** What to do with past matches you didn't file by hand, and those you did. */
export type ApplyChoice = 'all' | 'allButHandFiled' | 'none';

/** Another rule that matches some of the same transactions but files them elsewhere. */
export interface Clash {
  rule: Rule;
  count: number;
}

export const MAX_RULE_TEXT_LENGTH = 100;

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Why these criteria can't be saved, or null if they can. */
export function checkCriteria(c: RuleCriteria): string | null {
  const text = normalize(c.text);
  if (!text) return 'Enter the text to match.';
  if (text.length > MAX_RULE_TEXT_LENGTH) {
    return `Keep the text to ${String(MAX_RULE_TEXT_LENGTH)} characters or fewer.`;
  }
  if ((c.minAmount !== null && c.minAmount < 0) || (c.maxAmount !== null && c.maxAmount < 0)) {
    return 'Enter amounts without a minus sign.';
  }
  if (c.minAmount !== null && c.maxAmount !== null && c.minAmount > c.maxAmount) {
    return 'The lowest amount is more than the highest.';
  }
  if (c.fromDate !== null && c.toDate !== null && c.fromDate > c.toDate) {
    return 'The start date is after the end date.';
  }
  return null;
}

/** A rule that renames keeps matching the transactions it renamed. */
export function matches(
  c: RuleCriteria & Pick<Rule, 'rename'>,
  t: Pick<RuleTarget, 'merchant' | 'description' | 'amount' | 'date'>,
): boolean {
  const haystack = normalize(c.field === 'merchant' ? t.merchant : t.description);
  const needle = normalize(c.text);
  const renamed =
    c.field === 'merchant' && c.rename !== undefined && normalize(c.rename) === haystack;
  const textOk =
    renamed ||
    (c.match === 'contains'
      ? haystack.includes(needle)
      : c.match === 'startsWith'
        ? haystack.startsWith(needle)
        : haystack.endsWith(needle));
  if (!textOk) return false;
  if (c.direction === 'in' && t.amount <= 0) return false;
  if (c.direction === 'out' && t.amount >= 0) return false;
  const size = Math.abs(t.amount);
  if (c.minAmount !== null && size < c.minAmount) return false;
  if (c.maxAmount !== null && size > c.maxAmount) return false;
  if (c.fromDate !== null && t.date < c.fromDate) return false;
  if (c.toDate !== null && t.date > c.toDate) return false;
  return true;
}

type NamedTarget = Pick<RuleTarget, 'id' | 'merchant' | 'description' | 'amount' | 'date'>;

/**
 * After merchant names are cleaned up: rules that now match fewer transactions.
 * One is updated to the new name when the whole name matches exactly the transactions
 * it matched before ("Whole Foods Market" → "Whole Foods"). The rest are listed for you
 * to check ("Amzn Mktp" → "Amazon" would also catch Amazon Prime). `before` and `after`
 * hold the same transactions in the same order. Rules that match more are left alone.
 */
export function rulesForNewNames(
  rules: readonly Rule[],
  before: readonly NamedTarget[],
  after: readonly NamedTarget[],
): { updated: Rule[]; check: Rule[] } {
  const ids = (criteria: RuleCriteria, list: readonly NamedTarget[]) =>
    new Set(list.filter((t) => matches(criteria, t)).map((t) => t.id));
  const updated: Rule[] = [];
  const check: Rule[] = [];
  for (const rule of rules) {
    const was = ids(rule, before);
    const now = ids(rule, after);
    if ([...was].every((id) => now.has(id))) continue;
    const names = new Set(after.filter((t) => was.has(t.id)).map((t) => t.merchant));
    const [name] = names;
    const candidate = { ...rule, text: name ?? '' };
    const would = ids(candidate, after);
    if (
      rule.field === 'merchant' &&
      names.size === 1 &&
      would.size === was.size &&
      [...was].every((id) => would.has(id))
    ) {
      updated.push(candidate);
    } else {
      check.push(rule);
    }
  }
  return { updated, check };
}

function isNewer(a: Rule, b: Rule): boolean {
  return a.savedAt === b.savedAt ? a.id > b.id : a.savedAt > b.savedAt;
}

type Matchable = Pick<RuleTarget, 'merchant' | 'description' | 'amount' | 'date'>;

function newest<R extends Rule>(rules: readonly R[], t: Matchable): R | undefined {
  let best: R | undefined;
  for (const r of rules) if (matches(r, t) && (!best || isNewer(r, best))) best = r;
  return best;
}

/** A rule that files what it matches into a sub-category (not one that only tags). */
export type FilingRule = Rule & { subcategoryId: Id };

const files = (r: Rule): r is FilingRule => r.subcategoryId !== null;

/**
 * The rule that files this transaction: the most recently saved one that matches and has a
 * category. Rules that only tag never file.
 */
export function newestMatch(rules: readonly Rule[], t: Matchable): FilingRule | undefined {
  return newest(rules.filter(files), t);
}

/** The tags every matching rule adds, newest rule first, each once. */
export function tagsFor(rules: readonly Rule[], t: Matchable): Id[] {
  const sorted = rules
    .filter((r) => r.tagIds && matches(r, t))
    .sort((a, b) => (isNewer(a, b) ? -1 : 1));
  return [...new Set(sorted.flatMap((r) => r.tagIds ?? []))];
}

/** Tags a transaction gains: never any removed. */
export interface TagChange {
  transactionId: Id;
  add: Id[];
}

/** The rule's matches that lack some of its tags, with the ones each lacks. */
export function tagsToAdd(rule: Rule, transactions: readonly RuleTarget[]): TagChange[] {
  const tags = rule.tagIds ?? [];
  if (tags.length === 0) return [];
  const changes: TagChange[] = [];
  for (const t of transactions) {
    if (!matches(rule, t)) continue;
    const add = tags.filter((id) => !t.tagIds.includes(id));
    if (add.length > 0) changes.push({ transactionId: t.id, add });
  }
  return changes;
}

/**
 * The merchant name a rule gives this transaction: the newest matching rule that renames,
 * whichever rule files it. Null: keep the cleaned-up name.
 */
export function renameFor(
  rules: readonly Rule[],
  t: Pick<RuleTarget, 'merchant' | 'description' | 'amount' | 'date'>,
): string | null {
  return (
    newest(
      rules.filter((r) => r.rename !== undefined),
      t,
    )?.rename ?? null
  );
}

function clashes(rule: Rule, others: readonly Rule[], candidates: readonly RuleTarget[]): Clash[] {
  const counts = new Map<Id, Clash>();
  if (rule.subcategoryId === null) return [];
  const rivals = others.filter(
    (o) => o.id !== rule.id && o.subcategoryId !== null && o.subcategoryId !== rule.subcategoryId,
  );
  for (const t of candidates) {
    for (const o of rivals) {
      if (!matches(o, t)) continue;
      const clash = counts.get(o.id) ?? { rule: o, count: 0 };
      clash.count++;
      counts.set(o.id, clash);
    }
  }
  return [...counts.values()];
}

/** Past matches not already in the rule's category, split by whether you filed them by hand. */
function split(rule: Rule, candidates: readonly RuleTarget[]) {
  const toMove: RuleTarget[] = [];
  const handFiled: RuleTarget[] = [];
  // A rule that only tags moves nothing.
  if (rule.subcategoryId === null) return { toMove, handFiled };
  for (const t of candidates) {
    if (t.subcategoryId === rule.subcategoryId) continue;
    (t.categorySource === 'user' ? handFiled : toMove).push(t);
  }
  return { toMove, handFiled };
}

const ids = (ts: readonly RuleTarget[]) => ts.map((t) => t.id);

export interface NewRuleSummary {
  /** Matches filed some other way (or not at all) that would move to the rule's category. */
  toMove: Id[];
  /** Matches you filed by hand into another category. */
  handFiled: Id[];
  clashes: Clash[];
}

/** What saving a new rule could change, for the summary shown before you confirm. */
export function summarizeNewRule(
  rule: Rule,
  transactions: readonly RuleTarget[],
  otherRules: readonly Rule[],
): NewRuleSummary {
  const { toMove, handFiled } = split(
    rule,
    transactions.filter((t) => matches(rule, t)),
  );
  return {
    toMove: ids(toMove),
    handFiled: ids(handFiled),
    clashes: clashes(rule, otherRules, [...toMove, ...handFiled]),
  };
}

function fileUnder(rule: Rule, transactionIds: readonly Id[]): CategoryChange[] {
  const { subcategoryId } = rule;
  if (subcategoryId === null) return [];
  return transactionIds.map((transactionId) => ({
    transactionId,
    subcategoryId,
    source: 'rule',
  }));
}

/** Whether "all but hand-filed" is a real third option: some, but not all, were filed by hand. */
export function offersAllButHandFiled(group: { toMove: Id[]; handFiled: Id[] }): boolean {
  return group.handFiled.length > 0 && group.toMove.length > 0;
}

/** The choice selected at first: never overwrite what you filed by hand unless you say so. */
export function defaultChoice(group: { toMove: Id[]; handFiled: Id[] }): ApplyChoice {
  if (group.handFiled.length === 0) return 'all';
  return group.toMove.length > 0 ? 'allButHandFiled' : 'none';
}

function chosen(group: { toMove: Id[]; handFiled: Id[] }, choice: ApplyChoice): Id[] {
  if (choice === 'none') return [];
  return choice === 'all' ? [...group.toMove, ...group.handFiled] : group.toMove;
}

export function newRuleChanges(
  rule: Rule,
  summary: NewRuleSummary,
  choice: ApplyChoice,
): CategoryChange[] {
  return fileUnder(rule, chosen(summary, choice));
}

export interface RuleEditSummary {
  /**
   * Filed by the old version (still in its category) and still matching: they
   * move to the new category. Empty when the category didn't change.
   */
  moving: Id[];
  /** Filed by the old version but no longer matching, with where they'd go if re-filed. */
  noLongerMatch: CategoryChange[];
  /** Matching only now (or filed some other way): the same choice as a new rule. */
  newlyMatch: { toMove: Id[]; handFiled: Id[] };
  clashes: Clash[];
}

/**
 * What editing a rule could change. Transactions don't record which rule filed
 * them, so the old version's matches still in its category count as its own.
 */
export function summarizeEdit(
  before: Rule,
  after: Rule,
  transactions: readonly RuleTarget[],
  otherRules: readonly Rule[],
): RuleEditSummary {
  const others = otherRules.filter((r) => r.id !== after.id);
  const moving: RuleTarget[] = [];
  const noLongerMatch: CategoryChange[] = [];
  const fresh: RuleTarget[] = [];
  for (const t of transactions) {
    const own =
      before.subcategoryId !== null &&
      t.subcategoryId === before.subcategoryId &&
      matches(before, t);
    const matchesNow = matches(after, t);
    if (own && (matchesNow || after.subcategoryId === null)) {
      // A rule that stops filing leaves what it filed where it is.
      if (after.subcategoryId !== null && after.subcategoryId !== before.subcategoryId) {
        moving.push(t);
      }
    } else if (own) {
      const next = newestMatch(others, t);
      noLongerMatch.push({
        transactionId: t.id,
        subcategoryId: next?.subcategoryId ?? null,
        source: next ? 'rule' : null,
      });
    } else if (matchesNow) {
      fresh.push(t);
    }
  }
  const newlyMatch = split(after, fresh);
  return {
    moving: ids(moving),
    noLongerMatch,
    newlyMatch: { toMove: ids(newlyMatch.toMove), handFiled: ids(newlyMatch.handFiled) },
    clashes: clashes(after, others, [...moving, ...newlyMatch.toMove, ...newlyMatch.handFiled]),
  };
}

export interface EditChoices {
  /** Move the old version's matches to the new category. */
  move: boolean;
  /** Re-file the ones that no longer match (default: keep their category). */
  refile: boolean;
  newlyMatch: ApplyChoice;
}

export function editChanges(
  after: Rule,
  summary: RuleEditSummary,
  choices: EditChoices,
): CategoryChange[] {
  return [
    ...(choices.move ? fileUnder(after, summary.moving) : []),
    ...(choices.refile ? summary.noLongerMatch : []),
    ...fileUnder(after, chosen(summary.newlyMatch, choices.newlyMatch)),
  ];
}

/**
 * The rule offered after you file a transaction by hand: "merchant contains"
 * the merchant. For moves between your own accounts, "starts with" the
 * merchant up to any word with a number in it, so it covers every card or
 * account number ("Payment to Chase Card Ending in").
 */
export function suggestRule(t: Pick<RuleTarget, 'merchant'>, kind: CategoryKind): RuleCriteria {
  const base = {
    field: 'merchant',
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
  } as const;
  const merchant = t.merchant.trim().replace(/\s+/g, ' ');
  if (kind !== 'transfer') return { ...base, match: 'contains', text: merchant };
  // The words before the first one with a digit (a split, not a regex, to stay quick: audit F5).
  const words = merchant.split(' ');
  const firstWithDigit = words.findIndex((word) => /\d/.test(word));
  const beforeNumbers = (firstWithDigit === -1 ? words : words.slice(0, firstWithDigit))
    .join(' ')
    .trim();
  return { ...base, match: 'startsWith', text: beforeNumbers || merchant };
}
