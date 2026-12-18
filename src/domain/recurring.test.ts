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

  it('counts amounts a cent or so apart as the same, at a merchant that bills several', () => {
    // Tax rounding: $10.99 one month, $11.00 the next. Two monthly ones half a month apart
    // aren't one every 2 weeks.
    const music = monthly('Apple', '2026-01', 12, 10.99, 20).map((c, i) =>
      i % 2 ? { ...c, amount: minor(-1100) } : c,
    );
    const { items } = find([...monthly('Apple', '2026-01', 12, 2.99, 5), ...music]);
    expect(items.map((i) => [i.key, i.transactionIds.length, i.steady])).toEqual([
      ['apple#1099', 12, true],
      ['apple#299', 12, true],
    ]);
  });

  it('follows a price change at a merchant with other charges too', () => {
    const loan = [
      ...monthly('Home Loan', '2026-02', 10, 3600, 1),
      charge('Home Loan', '2026-06-15', 500), // an extra payment
      charge('Home Loan', '2026-12-01', 3678),
    ];
    const { items, ask } = find(loan);
    expect(ask).toEqual([]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      key: 'home loan#360000',
      amount: minor(367800),
      steady: true,
      previous: { amount: minor(360000), until: '2026-11' },
      stopped: false,
      next: '2027-01-01',
    });
    expect(items[0]?.transactionIds).toHaveLength(11);
  });

  it('allows a price change each year, as long as each price holds', () => {
    const rent = monthly('Landlord', '2024-07', 30, [
      ...Array<number>(12).fill(2000),
      ...Array<number>(12).fill(2100),
      ...Array<number>(6).fill(2200),
    ]);
    expect(find(rent).items[0]).toMatchObject({
      steady: true,
      amount: minor(220000),
      previous: { amount: minor(210000), until: '2026-06' },
    });
    // Not when a price doesn't hold.
    const back = monthly('Back', '2026-01', 9, [40, 40, 40, 55, 55, 40, 40, 40, 40]);
    expect(find(back).items[0]?.steady).toBe(false);
  });

  it('asks about a yearly one at a merchant with other purchases', () => {
    const amazon = [
      ...monthly('Amazon', '2026-01', 12, 8.99, 10),
      charge('Amazon', '2025-03-12', 139),
      charge('Amazon', '2026-03-12', 139),
      charge('Amazon', '2026-02-02', 23.5),
      charge('Amazon', '2026-05-17', 61.2),
      charge('Amazon', '2026-11-28', 12.75),
    ];
    const { items, ask } = find(amazon);
    expect(items.map((i) => [i.key, i.every])).toEqual([['amazon#899', 'month']]);
    expect(ask.map((i) => [i.key, i.every, i.next])).toEqual([
      ['amazon#13900', 'year', '2027-03-12'],
    ]);
  });

  it('lists one amount you said is recurring on a looser fit', () => {
    const amazon = [
      ...monthly('Amazon', '2026-01', 12, 8.99, 10),
      charge('Amazon', '2026-08-01', 25),
      charge('Amazon', '2026-09-15', 25),
      charge('Amazon', '2026-10-14', 25),
    ];
    expect(find(amazon).items.map((i) => i.key)).toEqual(['amazon#899']);
    expect(
      find(amazon, new Map([['amazon#2500', true]])).items.map((i) => [i.key, i.every]),
    ).toEqual([
      ['amazon#2500', 'month'],
      ['amazon#899', 'month'],
    ]);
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
      charge('Shop', '2026-11-01', 18),
      charge('Shop', '2026-12-01', 7),
    ];
    const shop = explain(amounts, 'Shop');
    expect(shop.why).toEqual({
      reason: 'amounts',
      counts: [
        [minor(3000), 1],
        [minor(1800), 1],
        [minor(1200), 1],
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

describe('card credits', () => {
  /** Money in on `date`, on `accountId`. */
  const credit = (merchant: string, date: IsoDate, dollars: number, accountId = 'card') =>
    charge(merchant, date, -dollars, { accountId });
  const plusDays = (date: IsoDate, days: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  it('nets a credit on the same card that pays a charge back', () => {
    const uber = monthly('Uber One', '2026-01', 12, 9.99, 5);
    const back = uber.map((c) => credit('Card Credit', plusDays(c.date, 2), 9.99));
    const [item] = find([...uber, ...back]).items;
    expect(item).toMatchObject({ amount: minor(999), back: minor(999), perYear: minor(0) });
    expect(item?.perMonth).toBe(minor(0));
    expect(item?.creditIds).toHaveLength(12);
  });

  it('counts a credit within 1% as paying it back in full', () => {
    const app = monthly('Apple', '2026-01', 12, 21.78);
    const back = app.map((c) => credit('Card Credit', plusDays(c.date, 1), 21.67));
    expect(find([...app, ...back]).items[0]).toMatchObject({
      back: minor(2178),
      perYear: minor(0),
    });
  });

  it('nets part of a charge when the merchant pays some back', () => {
    const netflix = monthly('Netflix', '2026-01', 12, 15.49);
    const back = netflix.map((c) => credit('Netflix', plusDays(c.date, 1), 10));
    const [item] = find([...netflix, ...back]).items;
    expect(item).toMatchObject({ back: minor(1000), perYear: minor(549 * 12) });
  });

  it('leaves credits on another card, long after, or at another merchant for less', () => {
    const gym = monthly('City Gym', '2026-01', 12, 89, 5);
    const elsewhere = [
      credit('Card Credit', '2026-12-06', 89, 'other card'),
      credit('Card Credit', '2026-11-25', 89), // 20 days after
      credit('Card Credit', '2026-10-06', 40), // less, from someone else
    ];
    const [item] = find([...gym, ...elsewhere]).items;
    expect(item).toMatchObject({ back: minor(0), perYear: minor(8900 * 12), creditIds: [] });
  });

  it('goes by the latest charge whose credit could have come, and uses each credit once', () => {
    const uber = monthly('Uber One', '2026-01', 12, 9.99, 5);
    // Paid back until November; December's credit could still come (it's Dec 15, 10 days on).
    const back = uber.slice(0, 11).map((c) => credit('Card Credit', plusDays(c.date, 2), 9.99));
    expect(find([...uber, ...back]).items[0]?.back).toBe(minor(999));
    // Stopped in October: November's charge went unpaid.
    const ended = back.slice(0, 10);
    expect(find([...uber, ...ended]).items[0]?.back).toBe(minor(0));
    // Two charges the same day can't share one credit.
    const twice = [...uber, ...monthly('Uber Two', '2026-01', 12, 9.99, 5)];
    const items = find([...twice, ...back]).items;
    expect(items.reduce((sum, i) => sum + i.creditIds.length, 0)).toBe(11);
  });

  it('is paid back only when credits paid its latest two charges, or its second and third newest', () => {
    const news = monthly('Daily News', '2026-01', 12, 8.15, 1);
    const paid = (months: number[]) =>
      months.map((m) => credit('Digital Credit', news[m]?.date ?? '', 8.15));
    // December's credit never came, but October's and November's did.
    expect(find([...news, ...paid([9, 10])]).items[0]).toMatchObject({ back: minor(815) });
    // The latest two.
    expect(find([...news, ...paid([10, 11])]).items[0]).toMatchObject({ back: minor(815) });
    // Not the latest and the third newest without the second.
    expect(find([...news, ...paid([9, 11])]).items[0]).toMatchObject({ back: minor(0) });
  });

  it('ignores money in that happens to match one charge, and leaves it for others', () => {
    const app = monthly('Apple', '2026-01', 12, 21.78, 6);
    const other = credit('Refund', '2026-12-08', 21.78);
    const [item] = find([...app, other]).items;
    expect(item).toMatchObject({ back: minor(0), perYear: minor(2178 * 12), creditIds: [] });
  });
});

describe('explainRecurring at a merchant with several amounts', () => {
  const explain = (charges: Charge[], merchant: string, answers = new Map<string, boolean>()) =>
    explainRecurring(charges, merchant, { today: TODAY, answers });
  const amazon = [
    ...monthly('Amazon', '2026-01', 12, 8.99, 10),
    charge('Amazon', '2025-03-12', 139),
    charge('Amazon', '2026-03-12', 139),
    charge('Amazon', '2026-09-01', 5),
    charge('Amazon', '2026-10-20', 5),
    charge('Amazon', '2026-02-02', 23.5),
    charge('Amazon', '2026-05-17', 61.2),
  ];

  it('says which of its amounts are found, and which can be made recurring', () => {
    expect(explain(amazon, 'Amazon').why).toEqual({
      reason: 'parts',
      parts: [
        {
          key: 'amazon#899',
          amount: minor(899),
          count: 12,
          every: 'month',
          status: 'listed',
          canMake: false,
        },
        {
          key: 'amazon#13900',
          amount: minor(13900),
          count: 2,
          every: 'year',
          status: 'asked',
          canMake: false,
        },
        {
          key: 'amazon#500',
          amount: minor(500),
          count: 2,
          every: null,
          status: 'notFound',
          canMake: true,
        },
      ],
      others: 2,
    });
    const said = explain(amazon, 'Amazon', new Map([['amazon#899', false]])).why;
    expect(said.reason === 'parts' && said.parts[0]).toMatchObject({
      key: 'amazon#899',
      status: 'notRecurring',
      canMake: true,
    });
  });

  it('says when one stopped, going by everything imported', () => {
    const data = [...monthly('Hulu', '2026-01', 8, 17.99), charge('Grocer', '2026-12-10', 20)];
    expect(explain(data, 'Hulu').why).toEqual({ reason: 'stopped', last: '2026-08-03' });
    const loan = [...monthly('Home Loan', '2026-01', 6, 3600, 1), ...data];
    const why = explain(
      [
        ...loan,
        ...monthly('Home Loan', '2026-07', 2, 3678, 1),
        charge('Home Loan', '2026-03-15', 500),
      ],
      'Home Loan',
    ).why;
    expect(why.reason === 'parts' && why.parts[0]).toMatchObject({ status: 'stopped' });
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
