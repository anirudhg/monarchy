import { describe, expect, it } from 'vitest';
import type { CategorySource, Rule, RuleCriteria } from './model';
import { minor } from './money';
import {
  checkCriteria,
  defaultChoice,
  editChanges,
  matches,
  newestMatch,
  newRuleChanges,
  offersAllButHandFiled,
  summarizeEdit,
  rulesForNewNames,
  suggestRule,
  summarizeNewRule,
  type RuleTarget,
  renameFor,
  tagsFor,
  tagsToAdd,
} from './rules';

function criteria(text: string, extra: Partial<RuleCriteria> = {}): RuleCriteria {
  return {
    field: 'merchant',
    match: 'contains',
    text,
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
    ...extra,
  };
}

function rule(
  id: string,
  text: string,
  subcategoryId: string | null,
  extra: Partial<Rule> = {},
): Rule {
  return {
    ...criteria(text),
    id,
    householdId: 'h1',
    subcategoryId,
    savedAt: '2026-12-01T00:00:00Z',
    ...extra,
  };
}

function txn(
  id: string,
  merchant: string,
  subcategoryId: string | null = null,
  categorySource: CategorySource | null = subcategoryId ? 'bank' : null,
  extra: Partial<RuleTarget> = {},
): RuleTarget {
  return {
    id,
    merchant,
    description: merchant.toUpperCase(),
    amount: minor(-2500),
    date: '2026-12-01',
    subcategoryId,
    categorySource,
    tagIds: [],
    ...extra,
  };
}

describe('matches', () => {
  const t = txn('t1', 'Amazon Marketplace', null, null, {
    description: 'Payment to Chase card ending in 1234   12/01',
    amount: minor(-4500),
    date: '2026-11-15',
  });

  it('matches text by contains, starts with and ends with, ignoring case and extra spaces', () => {
    expect(matches(criteria('market'), t)).toBe(true);
    expect(matches(criteria('AMAZON', { match: 'startsWith' }), t)).toBe(true);
    expect(matches(criteria('market', { match: 'startsWith' }), t)).toBe(false);
    expect(matches(criteria('place', { match: 'endsWith' }), t)).toBe(true);
    expect(matches(criteria('amazon', { match: 'endsWith' }), t)).toBe(false);
    expect(
      matches(
        criteria('payment to chase  card ending in', { field: 'description', match: 'startsWith' }),
        t,
      ),
    ).toBe(true);
    expect(matches(criteria('in 1234 12/01', { field: 'description', match: 'endsWith' }), t)).toBe(
      true,
    );
  });

  it('compares the amount’s size, ignoring sign, with inclusive bounds', () => {
    expect(matches(criteria('amazon', { maxAmount: minor(4500) }), t)).toBe(true);
    expect(matches(criteria('amazon', { maxAmount: minor(4499) }), t)).toBe(false);
    expect(matches(criteria('amazon', { minAmount: minor(4500) }), t)).toBe(true);
    expect(matches(criteria('amazon', { minAmount: minor(4501) }), t)).toBe(false);
    expect(
      matches(criteria('amazon', { minAmount: minor(4000) }), { ...t, amount: minor(4500) }),
    ).toBe(true);
  });

  it('checks the date range, inclusive', () => {
    expect(matches(criteria('amazon', { fromDate: '2026-11-15', toDate: '2026-11-15' }), t)).toBe(
      true,
    );
    expect(matches(criteria('amazon', { fromDate: '2026-11-16' }), t)).toBe(false);
    expect(matches(criteria('amazon', { toDate: '2026-11-14' }), t)).toBe(false);
  });

  it('checks money in or out, either when not set', () => {
    const refund = { ...t, amount: minor(4500) };
    expect(matches(criteria('amazon', { direction: 'out' }), t)).toBe(true);
    expect(matches(criteria('amazon', { direction: 'out' }), refund)).toBe(false);
    expect(matches(criteria('amazon', { direction: 'in' }), refund)).toBe(true);
    expect(matches(criteria('amazon', { direction: 'in' }), t)).toBe(false);
    expect(matches(criteria('amazon'), refund)).toBe(true);
  });
});

describe('checkCriteria', () => {
  it('accepts a plain rule', () => {
    expect(checkCriteria(criteria('Amazon'))).toBeNull();
  });

  it('rejects empty text, reversed ranges and negative amounts', () => {
    expect(checkCriteria(criteria('   '))).toMatch(/text/i);
    expect(checkCriteria(criteria('a', { minAmount: minor(500), maxAmount: minor(100) }))).toMatch(
      /amount/i,
    );
    expect(checkCriteria(criteria('a', { minAmount: minor(-1) }))).toMatch(/amount/i);
    expect(checkCriteria(criteria('a', { fromDate: '2026-12-02', toDate: '2026-12-01' }))).toMatch(
      /date/i,
    );
  });
});

describe('renameFor', () => {
  it('names a transaction as the newest matching rule that renames says', () => {
    const one = rule('r1', 'uber', 'subscriptions', {
      minAmount: minor(999),
      maxAmount: minor(999),
      rename: 'Uber One',
      savedAt: '2026-12-01T00:00:00Z',
    });
    // A newer rule that only files doesn't stop the rename.
    const rides = rule('r2', 'uber', 'taxi', { savedAt: '2026-12-05T00:00:00Z' });
    const membership = txn('t1', 'Uber', null, null, { amount: minor(-999) });
    expect(renameFor([rides, one], membership)).toBe('Uber One');
    expect(renameFor([rides, one], txn('t2', 'Uber'))).toBeNull();
    // It keeps matching what it renamed.
    expect(matches(one, { ...membership, merchant: 'Uber One' })).toBe(true);
    expect(newestMatch([one], { ...membership, merchant: 'Uber One' })?.id).toBe('r1');
  });
});

describe('newestMatch', () => {
  it('picks the most recently saved matching rule', () => {
    const older = rule('r1', 'amazon', 'shopping', { savedAt: '2026-12-01T00:00:00Z' });
    const newer = rule('r2', 'amazon', 'gifts', { savedAt: '2026-12-05T00:00:00Z' });
    const other = rule('r3', 'costco', 'groceries', { savedAt: '2026-12-09T00:00:00Z' });
    expect(newestMatch([newer, other, older], txn('t1', 'Amazon'))?.id).toBe('r2');
    expect(newestMatch([older, other], txn('t1', 'Target'))).toBeUndefined();
  });

  it('breaks a tie on saved time by id, so the result never depends on order', () => {
    const a = rule('a', 'amazon', 'shopping');
    const b = rule('b', 'amazon', 'gifts');
    expect(newestMatch([a, b], txn('t1', 'Amazon'))?.id).toBe('b');
    expect(newestMatch([b, a], txn('t1', 'Amazon'))?.id).toBe('b');
  });
});

describe('rules that only tag', () => {
  const kids = rule('kids', 'amazon', null, { tagIds: ['kids'], savedAt: '2026-12-09T00:00:00Z' });
  const shopping = rule('shop', 'amazon', 'shopping', { savedAt: '2026-12-01T00:00:00Z' });

  it('never file: the newest rule with a category does', () => {
    expect(newestMatch([kids, shopping], txn('t1', 'Amazon'))?.id).toBe('shop');
    expect(newestMatch([kids], txn('t1', 'Amazon'))).toBeUndefined();
  });

  it('can still rename', () => {
    const named = { ...kids, rename: 'Amazon Kids' };
    expect(renameFor([named, shopping], txn('t1', 'Amazon'))).toBe('Amazon Kids');
  });

  it('move nothing and clash with nothing', () => {
    const transactions = [txn('t1', 'Amazon', null), txn('t2', 'Amazon', 'gifts', 'user')];
    expect(summarizeNewRule(kids, transactions, [shopping])).toEqual({
      toMove: [],
      handFiled: [],
      clashes: [],
    });
    // Nor does a rule with a category clash with them.
    expect(summarizeNewRule(shopping, transactions, [kids]).clashes).toEqual([]);
  });

  it('leave their category alone when a rule drops its category', () => {
    const transactions = [txn('t1', 'Amazon', 'shopping', 'rule')];
    const summary = summarizeEdit(shopping, { ...shopping, subcategoryId: null }, transactions, []);
    expect(summary.moving).toEqual([]);
    expect(summary.noLongerMatch).toEqual([]);
    expect(summary.newlyMatch).toEqual({ toMove: [], handFiled: [] });
  });
});

describe('tagsFor', () => {
  it('adds up the tags of every matching rule, whichever one files it', () => {
    const rules = [
      rule('a', 'amazon', 'shopping', { tagIds: ['kids'] }),
      rule('b', 'amaz', null, { tagIds: ['kids', 'gifts'] }),
      rule('c', 'costco', 'groceries', { tagIds: ['bulk'] }),
      rule('d', 'amazon', 'gifts'),
    ];
    expect(tagsFor(rules, txn('t1', 'Amazon'))).toEqual(['kids', 'gifts']);
    expect(tagsFor(rules, txn('t2', 'Target'))).toEqual([]);
  });
});

describe('tagsToAdd', () => {
  it('lists the matches missing some of the rule’s tags, and only what they’re missing', () => {
    const tagging = rule('r', 'amazon', null, { tagIds: ['kids', 'gifts'] });
    const transactions = [
      txn('t1', 'Amazon'),
      txn('t2', 'Amazon', null, null, { tagIds: ['kids'] }),
      txn('t3', 'Amazon', null, null, { tagIds: ['gifts', 'kids', 'one-off'] }),
      txn('t4', 'Costco'),
    ];
    expect(tagsToAdd(tagging, transactions)).toEqual([
      { transactionId: 't1', add: ['kids', 'gifts'] },
      { transactionId: 't2', add: ['gifts'] },
    ]);
    expect(tagsToAdd(rule('n', 'amazon', 'shopping'), transactions)).toEqual([]);
  });
});

describe('summarizeNewRule', () => {
  const amazon = rule('new', 'amazon', 'shopping', { savedAt: '2026-12-10T00:00:00Z' });
  const transactions = [
    txn('t1', 'Amazon', null),
    txn('t2', 'Amazon', 'groceries', 'bank'),
    txn('t3', 'Amazon', 'gifts', 'user'),
    txn('t4', 'Amazon', 'shopping', 'user'),
    txn('t5', 'Costco', null),
  ];

  it('counts matches to move and those you filed by hand, skipping ones already there', () => {
    const summary = summarizeNewRule(amazon, transactions, []);
    expect(summary.toMove).toEqual(['t1', 't2']);
    expect(summary.handFiled).toEqual(['t3']);
    expect(summary.clashes).toEqual([]);
  });

  it('counts clashes with other rules that would file them differently', () => {
    const prime = rule('prime', 'amazon', 'subscriptions');
    const agrees = rule('agrees', 'amaz', 'shopping');
    const unrelated = rule('costco', 'costco', 'groceries');
    const summary = summarizeNewRule(amazon, transactions, [prime, agrees, unrelated]);
    expect(summary.clashes).toEqual([{ rule: prime, count: 3 }]);
  });

  it('turns a choice into changes', () => {
    const summary = summarizeNewRule(amazon, transactions, []);
    const filed = (id: string) => ({
      transactionId: id,
      subcategoryId: 'shopping',
      source: 'rule',
    });
    expect(newRuleChanges(amazon, summary, 'all')).toEqual([filed('t1'), filed('t2'), filed('t3')]);
    expect(newRuleChanges(amazon, summary, 'allButHandFiled')).toEqual([filed('t1'), filed('t2')]);
    expect(newRuleChanges(amazon, summary, 'none')).toEqual([]);
  });
});

describe('defaultChoice', () => {
  it('never pre-selects overwriting what you filed by hand', () => {
    expect(defaultChoice({ toMove: ['a'], handFiled: [] })).toBe('all');
    expect(defaultChoice({ toMove: ['a'], handFiled: ['b'] })).toBe('allButHandFiled');
    expect(defaultChoice({ toMove: [], handFiled: ['b'] })).toBe('none');
    expect(offersAllButHandFiled({ toMove: [], handFiled: ['b'] })).toBe(false);
    expect(offersAllButHandFiled({ toMove: ['a'], handFiled: ['b'] })).toBe(true);
  });
});

describe('summarizeEdit', () => {
  // Amazon → Shopping, edited to Amazon under $100 → Household.
  const before = rule('r1', 'amazon', 'shopping');
  const after = rule('r1', 'amazon', 'household', {
    maxAmount: minor(10000),
    savedAt: '2026-12-10T00:00:00Z',
  });
  const big = { amount: minor(-45000) };
  const transactions = [
    txn('own-small', 'Amazon', 'shopping', 'rule'),
    txn('own-big', 'Amazon', 'shopping', 'rule', big),
    txn('hand-gifts', 'Amazon', 'gifts', 'user'),
    txn('uncat', 'Amazon', null),
    txn('already', 'Amazon', 'household', 'user'),
    txn('costco', 'Costco', 'groceries', 'rule'),
  ];

  it('sorts matches into moving, no longer matching, and newly matching', () => {
    const summary = summarizeEdit(before, after, transactions, []);
    expect(summary.moving).toEqual(['own-small']);
    expect(summary.noLongerMatch.map((c) => c.transactionId)).toEqual(['own-big']);
    expect(summary.newlyMatch).toEqual({ toMove: ['uncat'], handFiled: ['hand-gifts'] });
  });

  it('moves nothing of its own when only the match changed, not the category', () => {
    const narrowed = { ...before, maxAmount: minor(10000) };
    const summary = summarizeEdit(before, narrowed, transactions, []);
    expect(summary.moving).toEqual([]);
    expect(summary.noLongerMatch.map((c) => c.transactionId)).toEqual(['own-big']);
  });

  it('re-files ones that no longer match through the other rules, else uncategorized', () => {
    const bigBuys = rule('big', 'amazon', 'electronics', { minAmount: minor(20000) });
    const summary = summarizeEdit(before, after, transactions, [bigBuys]);
    expect(summary.noLongerMatch).toEqual([
      { transactionId: 'own-big', subcategoryId: 'electronics', source: 'rule' },
    ]);
    const alone = summarizeEdit(before, after, transactions, []);
    expect(alone.noLongerMatch).toEqual([
      { transactionId: 'own-big', subcategoryId: null, source: null },
    ]);
  });

  it('turns choices into changes', () => {
    const summary = summarizeEdit(before, after, transactions, []);
    const toHousehold = (id: string) => ({
      transactionId: id,
      subcategoryId: 'household',
      source: 'rule',
    });
    expect(
      editChanges(after, summary, { move: true, refile: false, newlyMatch: 'allButHandFiled' }),
    ).toEqual([toHousehold('own-small'), toHousehold('uncat')]);
    expect(editChanges(after, summary, { move: false, refile: true, newlyMatch: 'all' })).toEqual([
      { transactionId: 'own-big', subcategoryId: null, source: null },
      toHousehold('uncat'),
      toHousehold('hand-gifts'),
    ]);
    expect(editChanges(after, summary, { move: false, refile: false, newlyMatch: 'none' })).toEqual(
      [],
    );
  });

  it('counts clashes among the ones that would move', () => {
    const prime = rule('prime', 'amazon', 'subscriptions');
    const summary = summarizeEdit(before, after, transactions, [prime]);
    expect(summary.clashes).toEqual([{ rule: prime, count: 3 }]);
  });
});

describe('performance', () => {
  it('summarizes a rule against thousands of transactions and hundreds of rules quickly', () => {
    const rules = Array.from({ length: 300 }, (_, i) =>
      rule(`r${String(i)}`, `shop${String(i)}`, `s${String(i)}`),
    );
    const transactions = Array.from({ length: 5000 }, (_, i) =>
      txn(`t${String(i)}`, `Shop${String(i % 400)} Store`),
    );
    const started = performance.now();
    summarizeNewRule(rule('new', 'store', 'shopping'), transactions, rules);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('suggestRule', () => {
  it('suggests “merchant contains” for ordinary spending', () => {
    expect(suggestRule(txn('t1', 'Blue Bottle Coffee'), 'expense')).toEqual(
      criteria('Blue Bottle Coffee'),
    );
  });

  it('suggests the start of the merchant, before any word with a number, for transfers', () => {
    const suggest = (merchant: string) => suggestRule(txn('t1', merchant), 'transfer');
    expect(suggest('Payment to Chase Card Ending in')).toEqual(
      criteria('Payment to Chase Card Ending in', { match: 'startsWith' }),
    );
    expect(suggest('Amex Epayment ACH Pmt W1234').text).toBe('Amex Epayment ACH Pmt');
    expect(suggest('Online Transfer to Sav ...4321').text).toBe('Online Transfer to Sav');
  });

  it('falls back to the whole merchant when it starts with a number', () => {
    expect(suggestRule(txn('t1', '1234 Transfer'), 'transfer').text).toBe('1234 Transfer');
  });
});

describe('rulesForNewNames', () => {
  // The bank's text stays the same; only the cleaned-up names change.
  const rows: [string, string, string, string][] = [
    ['t1', 'AMZN Mktp US*AB1CD2EF3', 'Amzn Mktp US', 'Amazon'],
    ['t2', 'AMZN Mktp US*XY9ZW8VU7', 'Amzn Mktp US', 'Amazon'],
    ['t3', 'WHOLE FOODS MARKET #10234', 'Whole Foods Market', 'Whole Foods'],
    ['t4', 'AMAZON PRIME*AB1CD2EF3', 'Amazon Prime', 'Amazon Prime'],
    ['t5', 'UBER *TRIP', 'Uber Trip', 'Uber'],
    ['t6', 'UBER *EATS', 'Uber Eats', 'Uber Eats'],
  ];
  const before = rows.map(([id, text, old]) => txn(id, old, null, null, { description: text }));
  const after = rows.map(([id, text, , now]) => txn(id, now, null, null, { description: text }));

  it('changes the text to the new name when that matches exactly the same transactions', () => {
    const rules = [
      rule('r1', 'Whole Foods Market', 'groceries', {
        match: 'startsWith',
        maxAmount: minor(9000),
      }),
      rule('r2', 'Uber', 'rides'),
    ];
    expect(rulesForNewNames(rules, before, after)).toEqual({
      updated: [{ ...rules[0], text: 'Whole Foods' }],
      check: [],
    });
  });

  it('lists a rule it can’t update without changing what it matches', () => {
    // "Amazon" would also match Amazon Prime; "Uber" would also match Uber Eats.
    const rules = [rule('r1', 'Amzn Mktp', 'shopping'), rule('r2', 'Trip', 'rides')];
    expect(rulesForNewNames(rules, before, after)).toEqual({ updated: [], check: rules });
  });

  it('leaves alone rules that match the same or more, and rules on the bank’s text', () => {
    const rules = [
      rule('r1', 'Uber', 'rides'),
      rule('r2', 'Amazon', 'shopping'),
      { ...rule('r3', 'AMZN', 'shopping'), field: 'description' as const },
    ];
    expect(rulesForNewNames(rules, before, after)).toEqual({ updated: [], check: [] });
  });
});

describe('suggestRule on hostile text (audit F5)', () => {
  it('is quick on a 40,000-character merchant', () => {
    const start = performance.now();
    suggestRule({ merchant: 'a'.repeat(40_000) }, 'transfer');
    expect(performance.now() - start).toBeLessThan(50);
  });

  it('still stops at the first word with a digit', () => {
    expect(suggestRule({ merchant: 'Online Transfer to Sav ...4321 x' }, 'transfer').text).toBe(
      'Online Transfer to Sav',
    );
  });
});
