import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import type { Category, Id, IsoDate, Subcategory } from './model';
import { minor } from './money';
import { billSubcategories, findRecurring, type Charge } from './recurring';

let n = 0;
const charge = (
  merchant: string,
  date: IsoDate,
  dollars: number,
  subcategoryId: Id | null = null,
) =>
  ({
    id: `t${String((n += 1))}`,
    merchant,
    date,
    amount: minor(Math.round(-dollars * 100)),
    subcategoryId,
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
  findRecurring(charges, { today: TODAY, answers, bills: new Set(['rent', 'power']) });

describe('findRecurring', () => {
  it('finds a monthly subscription, its next date and yearly cost', () => {
    const { items, ask } = find(monthly('Netflix', '2026-01', 12, 15.49));
    expect(ask).toEqual([]);
    expect(items).toHaveLength(1);
    const [netflix] = items;
    expect(netflix).toMatchObject({
      key: 'netflix',
      merchant: 'Netflix',
      every: 'month',
      kind: 'subscription',
      amount: minor(1549),
      steady: true,
      next: '2027-01-03',
      last: '2026-12-03',
      first: '2026-01-03',
      stopped: false,
      perMonth: minor(1549),
      perYear: minor(18588),
      previous: null,
    });
    expect(netflix?.transactionIds).toHaveLength(12);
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

  it('calls a bill whatever its amount, by its category or because the amount varies', () => {
    const rent = monthly('Landlord', '2026-01', 12, 2400, 1).map((c) => ({
      ...c,
      subcategoryId: 'rent',
    }));
    const power = monthly(
      'City Power',
      '2026-01',
      12,
      [64, 80, 95, 70, 88, 131, 120, 90, 72, 75, 84, 92],
      22,
    ).map((c) => ({ ...c, subcategoryId: 'power' }));
    const { items, ask } = find([...rent, ...power]);
    expect(items.map((i) => [i.merchant, i.kind, i.steady])).toEqual([
      ['Landlord', 'bill', true],
      ['City Power', 'bill', false],
    ]);
    const varied = items[1];
    expect(varied?.range).toEqual([minor(6400), minor(13100)]);
    // About: the average over the last 12 months.
    expect(varied?.amount).toBe(minor(8842));
    expect(ask).toEqual([]);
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

  it('finds a subscription among other charges from the same merchant', () => {
    const amazon = [
      ...monthly('Amazon', '2026-06', 7, 14.99, 9),
      charge('Amazon', '2026-07-21', 42.1),
      charge('Amazon', '2026-10-02', 8.5),
    ];
    const [item] = find(amazon).items;
    expect(item).toMatchObject({ every: 'month', amount: minor(1499) });
    expect(item?.transactionIds).toHaveLength(7);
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

describe('billSubcategories', () => {
  it('is Housing, Bills & Utilities and Insurance', () => {
    const base = { householdId: 'h', sortOrder: 0, archived: false };
    const group = (key: string, subs: [Id, string | null][]): CategoryTree => {
      const category: Category = { ...base, id: key, key, name: key, kind: 'expense' };
      return {
        category,
        subcategories: subs.map(([id, subKey]): Subcategory => ({
          ...base,
          id,
          key: subKey,
          categoryId: key,
          name: id,
        })),
      };
    };
    const tree = [
      group('housing', [['rent', 'mortgage-rent']]),
      group('bills-utilities', [
        ['power', 'gas-electric'],
        ['mine', null],
      ]),
      group('financial', [
        ['insurance', 'insurance'],
        ['fees', 'financial-fees'],
      ]),
      group('food-dining', [['groceries', 'groceries']]),
    ];
    expect([...billSubcategories(tree)]).toEqual(['rent', 'power', 'mine', 'insurance']);
  });
});
