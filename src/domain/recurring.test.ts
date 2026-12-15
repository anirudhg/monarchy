import { describe, expect, it } from 'vitest';
import type { Id, IsoDate } from './model';
import { minor } from './money';
import { dueBetween, explainRecurring, findRecurring, type Charge } from './recurring';

let n = 0;
const charge = (
  merchant: string,
  date: IsoDate,
  dollars: number,
  { subcategoryId = null, accountId = 'card' }: { subcategoryId?: Id | null; accountId?: Id } = {},
) =>
  ({
    id: `t${String((n += 1))}`,
    merchant,
    date,
    amount: minor(Math.round(-dollars * 100)),
    subcategoryId,
    accountId,
  }) satisfies Charge;

/** One charge on `day` of each month from `from` ("YYYY-MM") for `count` months. */
const monthly = (
  merchant: string,
  from: string,
  count: number,
  dollars: number | number[],
  day = 3,
) =>
  Array.from({ length: count }, (_, i) => {
    const y = Number(from.slice(0, 4));
    const m = Number(from.slice(5, 7)) - 1 + i;
    const date = `${String(y + Math.floor(m / 12))}-${String((m % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return charge(merchant, date, Array.isArray(dollars) ? (dollars[i] ?? 0) : dollars);
  });

const TODAY = '2026-12-15';
const find = (charges: Charge[], answers: ReadonlyMap<string, boolean> = new Map()) =>
  findRecurring(charges, { today: TODAY, answers });

describe('findRecurring', () => {
  it('finds a monthly charge, its next date, yearly cost, category and account', () => {
    const netflix = monthly('Netflix', '2026-01', 12, 15.49).map((c, i) => ({
      ...c,
      subcategoryId: 'fun',
      accountId: i < 6 ? 'old card' : 'card',
    }));
    const { items, ask } = find(netflix);
    expect(ask).toEqual([]);
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item).toMatchObject({
      key: 'netflix',
      merchant: 'Netflix',
      every: 'month',
      amount: minor(1549),
      steady: true,
      next: '2027-01-03',
      last: '2026-12-03',
      first: '2026-01-03',
      stopped: false,
      perMonth: minor(1549),
      perYear: minor(18588),
      previous: null,
      subcategoryId: 'fun',
      // The account of the latest charge first.
      accountIds: ['card', 'old card'],
    });
    expect(item?.transactionIds).toHaveLength(12);
  });

  it('finds weekly charges, like a cook who comes every week', () => {
    const weeks = Array.from({ length: 8 }, (_, i) =>
      charge('Home cook', new Date(Date.UTC(2026, 9, 20 + i * 7)).toISOString().slice(0, 10), 200),
    );
    const [cook] = find(weeks).items;
    expect(cook).toMatchObject({ every: 'week', next: '2026-12-15', perYear: minor(1040000) });
    expect(cook?.perMonth).toBe(minor(86667));
  });

  it('finds a yearly charge, but asks about it with only two charges', () => {
    const prime = [
      charge('Amazon Prime', '2025-03-12', 139),
      charge('Amazon Prime', '2026-03-12', 139),
    ];
    const { items, ask } = find(prime);
    expect(items).toEqual([]);
    expect(ask).toHaveLength(1);
    expect(ask[0]).toMatchObject({ every: 'year', next: '2027-03-12', perMonth: minor(1158) });
    // Once you say it's recurring, it's listed.
    expect(find(prime, new Map([['amazon prime', true]])).items).toHaveLength(1);
  });

  it('shows an amount that varies as an average, with its range', () => {
    const power = monthly(
      'City Power',
      '2026-01',
      12,
      [64, 80, 95, 70, 88, 120, 120, 90, 72, 75, 84, 92],
      22,
    );
    const { items, ask } = find(power);
    expect(ask).toEqual([]);
    expect(items[0]).toMatchObject({ steady: false, range: [minor(6400), minor(12000)] });
    // About: the average over the last 12 months.
    expect(items[0]?.amount).toBe(minor(8750));
  });

  it('notes a price change', () => {
    const nyt = monthly(
      'New York Times',
      '2026-01',
      12,
      [17, 17, 17, 17, 17, 17, 17, 17, 17, 25, 25, 25],
    );
    const [item] = find(nyt).items;
    expect(item).toMatchObject({
      steady: true,
      amount: minor(2500),
      previous: { amount: minor(1700), until: '2026-09' },
    });
  });

  it('allows an occasional missed or late charge', () => {
    const gym = monthly('City Gym', '2026-01', 12, 89).filter((c) => !c.date.startsWith('2026-05'));
    // Posted a week late in August, on time again in September.
    const late = gym.map((c) => (c.date === '2026-08-03' ? { ...c, date: '2026-08-10' } : c));
    const [item] = find(late).items;
    expect(item).toMatchObject({ every: 'month', amount: minor(8900) });
    expect(item?.transactionIds).toHaveLength(11);
    // Not when charges are mostly missed.
    const patchy = monthly('Patchy', '2026-01', 12, 10).filter((_, i) =>
      [0, 2, 5, 6, 9].includes(i),
    );
    expect(find(patchy).items).toEqual([]);
  });

  it('finds each subscription at a merchant that bills several, apart from other purchases', () => {
    const apple = [
      ...monthly('Apple', '2026-01', 12, 2.99, 5),
      ...monthly('Apple', '2026-03', 10, 10.99, 20),
      charge('Apple', '2026-07-21', 42.1),
      charge('Apple', '2026-10-02', 0.99),
    ];
    const { items } = find(apple);
    expect(items.map((i) => [i.key, i.amount, i.transactionIds.length])).toEqual([
      ['apple#1099', minor(1099), 10],
      ['apple#299', minor(299), 12],
    ]);
    // Each is answered for on its own.
    expect(find(apple, new Map([['apple#299', false]])).items.map((i) => i.key)).toEqual([
      'apple#1099',
    ]);
  });

  it('lists one you said is recurring even when its charges are uneven', () => {
    const cleaner = ['2026-08-02', '2026-08-20', '2026-10-04', '2026-11-01', '2026-12-06'].map(
      (date) => charge('House cleaner', date, 120),
    );
    expect(find(cleaner).items).toEqual([]);
    const [item] = find(cleaner, new Map([['house cleaner', true]])).items;
    expect(item).toMatchObject({ every: 'month', next: '2027-01-06' });
  });

  it('marks one stopped once a charge is well past due, by what has been imported', () => {
    const hulu = monthly('Hulu', '2026-01', 8, 17.99);
    const later = charge('Grocer', '2026-12-10', 20);
    const [item] = find([...hulu, later]).items;
    expect(item).toMatchObject({ stopped: true, last: '2026-08-03' });
    // Not when nothing later has been imported yet: its charge may just not be in.
    expect(find(hulu).items[0]?.stopped).toBe(false);
    // Not asked about once it's stopped.
    expect(find([...hulu.slice(6), later]).ask).toEqual([]);
  });

  it('leaves out irregular spending, money in and what you said is not recurring', () => {
    const groceries = [
      charge('Grocer', '2026-11-02', 80),
      charge('Grocer', '2026-11-05', 30),
      charge('Grocer', '2026-11-19', 120),
      charge('Grocer', '2026-12-01', 64),
    ];
    const pay = monthly('Payroll', '2026-01', 12, -4500);
    expect(find([...groceries, ...pay]).items).toEqual([]);
    const netflix = monthly('Netflix', '2026-01', 12, 15.49);
    expect(find(netflix, new Map([['netflix', false]])).items).toEqual([]);
  });

  it('asks about one with only two charges, or with amounts that swing a lot', () => {
    const { items, ask } = find([
      ...monthly('Parking garage', '2026-10', 2, 40),
      ...monthly('Corner shop', '2026-06', 6, [5, 60, 12, 90, 3, 45]),
    ]);
    expect(items).toEqual([]);
    expect(ask.map((i) => i.merchant)).toEqual(['Parking garage', 'Corner shop']);
  });
});

describe('explainRecurring', () => {
  const explain = (charges: Charge[], merchant: string, answers = new Map<string, boolean>()) =>
    explainRecurring(charges, merchant, { today: TODAY, answers });

  it('says a listed one is listed, and an unclear one is waiting to be asked', () => {
    const data = [
      ...monthly('Netflix', '2026-01', 12, 15.49),
      ...monthly('Garage', '2026-10', 2, 40),
    ];
    expect(explain(data, 'Netflix').why).toEqual({ reason: 'listed' });
    expect(explain(data, 'Garage').why).toEqual({ reason: 'asked' });
    expect(explain(data, 'netflix', new Map([['netflix', false]])).why).toEqual({
      reason: 'notRecurring',
    });
  });

  it('says why one is missing: too few charges, uneven gaps, or several amounts', () => {
    expect(explain([charge('Once', '2026-11-01', 9)], 'Once')).toMatchObject({
      why: { reason: 'tooFew', count: 1 },
      canMake: false,
    });
    const uneven = ['2026-06-01', '2026-06-20', '2026-09-02', '2026-09-09'].map((d) =>
      charge('Uneven', d, 12),
    );
    expect(explain(uneven, 'Uneven')).toMatchObject({
      why: { reason: 'uneven', gaps: [19, 74, 7] },
      canMake: false,
    });
    const amounts = [
      charge('Shop', '2026-09-01', 12),
      charge('Shop', '2026-09-20', 30),
      charge('Shop', '2026-11-01', 12),
      charge('Shop', '2026-12-01', 7),
    ];
    const shop = explain(amounts, 'Shop');
    expect(shop.why).toEqual({
      reason: 'amounts',
      counts: [
        [minor(1200), 2],
        [minor(3000), 1],
        [minor(700), 1],
      ],
    });
    expect(shop.canMake).toBe(true);
    // Its charges, newest first.
    expect(shop.charges.map((c) => c.date)).toEqual([
      '2026-12-01',
      '2026-11-01',
      '2026-09-20',
      '2026-09-01',
    ]);
  });
});

describe('dueBetween', () => {
  it('lists every charge due in a window, each time a weekly one comes round', () => {
    const weeks = Array.from({ length: 8 }, (_, i) =>
      charge('Home cook', new Date(Date.UTC(2026, 9, 20 + i * 7)).toISOString().slice(0, 10), 200),
    );
    const { items } = find([...weeks, ...monthly('Streamflix', '2025-12', 12, 15.49, 28)]);
    expect(
      dueBetween(items, '2026-12-15', '2027-01-14').map((d) => [d.date, d.item.merchant]),
    ).toEqual([
      ['2026-12-15', 'Home cook'],
      ['2026-12-22', 'Home cook'],
      ['2026-12-28', 'Streamflix'],
      ['2026-12-29', 'Home cook'],

      ['2027-01-05', 'Home cook'],
      ['2027-01-12', 'Home cook'],
    ]);
  });

  it('skips a late one’s missed date, and leaves out what stopped', () => {
    // Last charged Nov 5: Dec 5 is past, Jan 5 is due.
    const { items } = find([
      ...monthly('Gym', '2026-06', 6, 40, 5),
      ...monthly('Old app', '2026-01', 6, 9),
    ]);
    expect(
      dueBetween(items, '2026-12-15', '2027-01-14').map((d) => [d.date, d.item.merchant]),
    ).toEqual([['2027-01-05', 'Gym']]);
  });
});
