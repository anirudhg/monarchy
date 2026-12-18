import { describe, expect, it } from 'vitest';
import type { Id, IsoDate } from './model';
import { abs, minor } from './money';
import {
  billSubcategories,
  dueBetween,
  dueTotal,
  explainRecurring,
  findRecurring,
  type Charge,
} from './recurring';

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

  it('finds one that started again after a long break', () => {
    const netflix = [
      charge('Netflix', '2025-02-03', 15.49),
      ...monthly('Netflix', '2026-03', 10, 15.49),
    ];
    const [item] = find(netflix).items;
    expect(item).toMatchObject({ every: 'month', first: '2026-03-03', amount: minor(1549) });
    expect(item?.transactionIds).toHaveLength(10);
    // Not with fewer than three since the break.
    expect(
      find([charge('Netflix', '2025-02-03', 15.49), ...monthly('Netflix', '2026-11', 2, 15.49)])
        .items,
    ).toEqual([]);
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
    // Not when a price doesn't hold, and the latest two differ.
    const back = monthly('Back', '2026-01', 9, [40, 40, 40, 55, 55, 40, 40, 40, 45]);
    expect(find(back).items[0]?.steady).toBe(false);
  });

  it('settles on a price once the last two charges match, however it varied before', () => {
    const plan = monthly('Phone Plan', '2026-01', 9, [40, 55, 48, 62, 51, 44, 58, 35, 35]);
    expect(find(plan).items[0]).toMatchObject({
      steady: true,
      amount: minor(3500),
      range: null,
      previous: { amount: minor(5800), until: '2026-07' },
    });
    // One charge at a new price after varying is still about the average.
    const once = monthly('Phone Plan', '2026-01', 9, [40, 55, 48, 62, 51, 44, 58, 35, 41]);
    expect(find(once).items[0]?.steady).toBe(false);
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
  /** A credit for each of these months' charges (0 is the first), `days` after it. */
  const creditsFor = (
    charges: Charge[],
    months: number[],
    {
      dollars,
      days = 0,
      merchant = 'Card Credit',
    }: { dollars: number; days?: number; merchant?: string },
  ) => months.map((m) => credit(merchant, plusDays(charges[m]?.date ?? '', days), dollars));
  const all = (n: number) => Array.from({ length: n }, (_, i) => i);

  describe('which money in pays a charge back', () => {
    it('the same amount on the same card, from two days before to ten after', () => {
      for (const days of [-2, 0, 2, 10]) {
        const uber = monthly('Uber One', '2026-01', 12, 9.99, 5);
        const [item] = find([...uber, ...creditsFor(uber, all(12), { dollars: 9.99, days })]).items;
        expect(item, `${String(days)} days`).toMatchObject({ back: minor(999), perYear: minor(0) });
        expect(item?.creditIds).toHaveLength(12);
      }
    });

    it('not three days before, or eleven after', () => {
      for (const days of [-3, 11]) {
        const uber = monthly('Uber One', '2026-01', 12, 9.99, 5);
        const [item] = find([...uber, ...creditsFor(uber, all(12), { dollars: 9.99, days })]).items;
        expect(item, `${String(days)} days`).toMatchObject({ back: minor(0), creditIds: [] });
      }
    });

    it('within 1% pays it back in full', () => {
      const app = monthly('Apple', '2026-01', 12, 21.78);
      const [item] = find([...app, ...creditsFor(app, all(12), { dollars: 21.67, days: 1 })]).items;
      expect(item).toMatchObject({ back: minor(2178), perYear: minor(0) });
    });

    it('a credit named unlike the merchant: card credits rarely carry its name', () => {
      const hulu = monthly('Hulu', '2026-01', 12, 12.99, 11);
      const credits = creditsFor(hulu, all(12), {
        dollars: 12.99,
        merchant: 'Platinum Digital Entertainment Credit',
      });
      expect(find([...hulu, ...credits]).items[0]).toMatchObject({ back: minor(1299) });
    });

    it('two charges paid back on the same day each get their own credit, by amount', () => {
      const hulu = monthly('Hulu', '2026-01', 12, 12.99, 1);
      const news = monthly('Daily News', '2026-01', 12, 8.15, 1);
      const name = { merchant: 'Platinum Digital Entertainment Credit' };
      const credits = [
        ...creditsFor(hulu, all(12), { dollars: 12.99, ...name }),
        ...creditsFor(news, all(12), { dollars: 8.15, ...name }),
      ];
      const items = find([...hulu, ...news, ...credits]).items;
      expect(items.map((i) => [i.merchant, i.back, i.creditIds.length])).toEqual([
        ['Hulu', minor(1299), 12],
        ['Daily News', minor(815), 12],
      ]);
    });

    it('less from the same merchant pays part', () => {
      const netflix = monthly('Netflix', '2026-01', 12, 15.49);
      const back = creditsFor(netflix, all(12), { dollars: 10, days: 1, merchant: 'Netflix' });
      const [item] = find([...netflix, ...back]).items;
      expect(item).toMatchObject({ back: minor(1000), perYear: minor(549 * 12) });
      expect(item?.perMonth).toBe(minor(549));
    });

    it('not on another card, or for less from someone else', () => {
      const gym = monthly('City Gym', '2026-01', 12, 89, 5);
      const elsewhere = [
        ...creditsFor(gym, all(12), { dollars: 89 }).map((c) => ({ ...c, accountId: 'other' })),
        ...creditsFor(gym, all(12), { dollars: 40 }),
      ];
      const [item] = find([...gym, ...elsewhere]).items;
      expect(item).toMatchObject({ back: minor(0), perYear: minor(8900 * 12), creditIds: [] });
    });

    it('each credit once: two charges the same day can’t share one', () => {
      const one = monthly('Uber One', '2026-01', 12, 9.99, 5);
      const two = monthly('Uber Two', '2026-01', 12, 9.99, 5);
      const credits = creditsFor(one, all(12), { dollars: 9.99, days: 2 });
      const items = find([...one, ...two, ...credits]).items;
      expect(items.reduce((sum, i) => sum + i.creditIds.length, 0)).toBe(12);
      expect(items.filter((i) => i.back > 0)).toHaveLength(1);
    });
  });

  describe('when it counts as paid back', () => {
    const news = () => monthly('Daily News', '2026-01', 12, 8.15, 1);
    const paidIn = (months: number[]) => {
      const charges = news();
      return find([...charges, ...creditsFor(charges, months, { dollars: 8.15 })]).items[0];
    };

    it('credits paid its latest two charges', () => {
      expect(paidIn([10, 11])).toMatchObject({ back: minor(815), perYear: minor(0) });
    });

    it('or its second and third newest: the latest’s credit missed, or not in yet', () => {
      expect(paidIn([9, 10])).toMatchObject({ back: minor(815), perYear: minor(0) });
    });

    it('not the latest and third newest without the second', () => {
      expect(paidIn([9, 11])).toMatchObject({ back: minor(0), creditIds: [] });
    });

    it('not once credits stopped: the latest two unpaid', () => {
      expect(paidIn(all(10))).toMatchObject({ back: minor(0), perYear: minor(815 * 12) });
    });

    it('not money in that happens to match one charge, which is left for others', () => {
      // Another purchase refunded at a similar price.
      const app = monthly('Apple', '2026-01', 12, 21.78, 6);
      const refund = credit('Refund', '2026-12-08', 21.78);
      const [item] = find([...app, refund]).items;
      expect(item).toMatchObject({ back: minor(0), perYear: minor(2178 * 12), creditIds: [] });
      // Which another charge on the card can then use.
      const pair = monthly('Cloud Drive', '2026-10', 2, 21.78, 28);
      const later = credit('Card Credit', '2026-10-28', 21.78);
      const items = find([...app, ...pair, refund, later], new Map([['cloud drive', true]])).items;
      expect(items.find((i) => i.merchant === 'Cloud Drive')).toMatchObject({ back: minor(2178) });
    });

    it('a yearly one, paid back both years', () => {
      const clear = [charge('Clear', '2025-03-10', 219), charge('Clear', '2026-03-10', 219)];
      const credits = clear.map((c) => credit('Clear Plus Credit', c.date, 219));
      const [item] = find([...clear, ...credits], new Map([['clear', true]])).items;
      expect(item).toMatchObject({ every: 'year', back: minor(21900), perYear: minor(0) });
    });

    it('paid in full by the last two is reimbursed, even when the amount is an average', () => {
      // The price wanders (an outlier ten months ago, then $12.99 and $13.49), so the amount is
      // about the average; the credits still pay each charge in full.
      const hulu = monthly(
        'Hulu',
        '2026-01',
        12,
        [12.99, 17.99, ...Array<number>(8).fill(12.99), 12.99, 13.49],
        11,
      );
      const credits = hulu.map((c) => credit('Digital Credit', c.date, abs(c.amount) / 100));
      const [item] = find([...hulu, ...credits]).items;
      expect(item?.back).toBe(item?.amount);
      expect(item?.perYear).toBe(minor(0));
    });

    it('part paid back goes by the newer of the two', () => {
      const netflix = monthly('Netflix', '2026-01', 12, 15.49);
      const back = [
        ...creditsFor(netflix, [10], { dollars: 8, merchant: 'Netflix' }),
        ...creditsFor(netflix, [11], { dollars: 10, merchant: 'Netflix' }),
      ];
      expect(find([...netflix, ...back]).items[0]).toMatchObject({ back: minor(1000) });
    });
  });
});

describe('a bill filed under Bills & Utilities', () => {
  const bills = new Set(['power']);
  const findBills = (charges: Charge[]) =>
    findRecurring(charges, { today: TODAY, answers: new Map(), bills });
  const filed = (charges: Charge[]) => charges.map((c) => ({ ...c, subcategoryId: 'power' }));
  // A year of power bills, from $95 in spring to $318 in August.
  const amounts = [260, 240, 180, 120, 95, 140, 215, 278, 318, 236, 189, 199];

  it('is listed though it swings a lot, at about its average', () => {
    const power = filed(monthly('Power Co', '2026-01', 12, amounts, 27));
    const { items, ask } = findBills(power);
    expect(ask).toEqual([]);
    expect(items[0]).toMatchObject({ steady: false, range: [minor(9500), minor(31800)] });
    // Not filed as a bill, it's asked about.
    expect(find(monthly('Power Co', '2026-01', 12, amounts, 27)).ask).toHaveLength(1);
  });

  it('keeps its schedule through an extra charge, such as a second bill one month', () => {
    const power = filed([
      ...monthly('Power Co', '2026-01', 12, amounts, 27),
      charge('Power Co', '2026-05-03', 42),
    ]);
    const [item] = findBills(power).items;
    expect(item).toMatchObject({ every: 'month', next: '2027-01-27' });
    expect(item?.transactionIds).toHaveLength(12);
  });

  it('is listed in Missing one? too, where an extra charge repeats an amount', () => {
    // An extra $42 charge, and a month's bill that was $42 too: several amounts.
    const power = filed([
      ...monthly('Power Co', '2026-01', 12, [...amounts.slice(0, 6), 42, ...amounts.slice(7)], 27),
      charge('Power Co', '2026-05-03', 42),
    ]);
    const options = { today: TODAY, answers: new Map<string, boolean>(), bills };
    expect(explainRecurring(power, 'Power Co', options).why).toEqual({ reason: 'listed' });
    expect(explainRecurring(power, 'Power Co', { ...options, bills: new Set() }).why.reason).toBe(
      'parts',
    );
  });

  it('starts its schedule after a long break: one charge a year before the rest', () => {
    // A bill from a year before, then eleven monthly ones; two of those are within 1%.
    const bills11 = [410, 330, 250, 251, 190, 160, 205, 290, 230, 140, 150];
    const power = filed([
      charge('Power Co', '2025-01-02', 520),
      ...monthly('Power Co', '2026-01', 11, bills11, 28),
    ]);
    const [item] = findBills(power).items;
    expect(item).toMatchObject({ every: 'month', steady: false, first: '2026-01-28' });
    expect(item?.transactionIds).toHaveLength(11);
    const options = { today: TODAY, answers: new Map<string, boolean>(), bills };
    expect(explainRecurring(power, 'Power Co', options).why).toEqual({ reason: 'listed' });
  });

  it('needs its last three the same for one price', () => {
    const twice = filed(
      monthly('Power Co', '2026-01', 12, [...amounts.slice(0, 10), 150, 150], 27),
    );
    expect(findBills(twice).items[0]).toMatchObject({ steady: false });
    const thrice = filed(
      monthly('Power Co', '2026-01', 12, [...amounts.slice(0, 9), 150, 150, 150], 27),
    );
    expect(findBills(thrice).items[0]).toMatchObject({ steady: true, amount: minor(15000) });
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

describe('dueTotal', () => {
  it('adds what each charge due costs after what’s paid back, like Per month', () => {
    const credit = (date: IsoDate, dollars: number) =>
      charge('Card Credit', date, -dollars, { accountId: 'card' });
    const hulu = monthly('Hulu', '2026-01', 11, 12.99, 20);
    const netflix = monthly('Netflix', '2026-01', 11, 15.49, 22);
    const gym = monthly('City Gym', '2026-01', 11, 89, 25);
    const { items } = find([
      ...hulu,
      ...hulu.map((c) => credit(c.date, 12.99)),
      ...netflix,
      ...netflix.map((c) => charge('Netflix', c.date, -10, { accountId: 'card' })),
      ...gym,
    ]);
    const due = dueBetween(items, '2026-12-15', '2027-01-14');
    expect(due.map((d) => d.item.merchant).sort()).toEqual(['City Gym', 'Hulu', 'Netflix']);
    // Hulu’s paid back in full, Netflix $10 of $15.49.
    expect(dueTotal(due)).toBe(minor(8900 + 549));
  });
});

describe('billSubcategories', () => {
  it('is every sub-category under Bills & Utilities, by its key, whatever it’s called', () => {
    const tree = [
      {
        category: { key: 'bills-utilities', name: 'Home bills' },
        subcategories: [{ id: 'power' }, { id: 'water' }],
      },
      { category: { key: 'food-dining', name: 'Food & Dining' }, subcategories: [{ id: 'cafe' }] },
    ];
    expect([...billSubcategories(tree)]).toEqual(['power', 'water']);
  });
});
