import { describe, expect, it } from 'vitest';
import type { Transaction } from './model';
import { minor } from './money';
import {
  checkInAdjustments,
  guessLineKey,
  needsUpdate,
  paycheckBreakdown,
  paycheckDifference,
  takeHome,
  versionFor,
  withPaychecks,
  type PaycheckTemplate,
} from './paychecks';

// Made-up pay: $5,000 gross, $1,500 out, $3,500 take home.
const SUB = {
  pay: 'sub-pay',
  tax: 'sub-tax',
  retire: 'sub-401k',
  medical: 'sub-med',
  rsu: 'sub-rsu',
};

const FIRST = {
  from: '2026-01-15',
  gross: minor(500000),
  lines: [
    { name: 'Federal tax', amount: minor(80000), subcategoryId: SUB.tax },
    { name: 'Social Security', amount: minor(31000), subcategoryId: SUB.tax },
    { name: '401k', amount: minor(30000), subcategoryId: SUB.retire },
    { name: 'Medical', amount: minor(9000), subcategoryId: SUB.medical },
  ],
};

function template(overrides: Partial<PaycheckTemplate> = {}): PaycheckTemplate {
  return {
    id: 'p1',
    householdId: 'h1',
    name: 'Example Co',
    merchantKey: 'example co payroll',
    versions: [
      {
        from: '2026-01-15',
        gross: minor(500000),
        lines: [
          { name: 'Federal tax', amount: minor(80000), subcategoryId: SUB.tax },
          { name: 'Social Security', amount: minor(31000), subcategoryId: SUB.tax },
          { name: '401k', amount: minor(30000), subcategoryId: SUB.retire },
          { name: 'Medical', amount: minor(9000), subcategoryId: SUB.medical },
        ],
      },
    ],
    vests: [],
    checkIns: [],
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

let next = 0;
function deposit(date: string, cents: number, merchant = 'Example Co Payroll'): Transaction {
  next += 1;
  return {
    id: `t${String(next)}`,
    householdId: 'h1',
    accountId: 'a1',
    importId: 'i1',
    date,
    amount: minor(cents),
    currency: 'USD',
    description: merchant.toUpperCase(),
    merchant,
    bankCategory: null,
    subcategoryId: SUB.pay,
    categorySource: 'rule',
    oneOff: false,
    note: null,
    dedupKey: `k${String(next)}`,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

const sum = (flows: readonly Transaction[]) => flows.reduce((total, t) => total + t.amount, 0);

describe('templates', () => {
  it('takes the deductions from gross pay', () => {
    expect(takeHome(FIRST)).toBe(350000);
  });

  it('uses the newest version from before the paycheck, and the first for older ones', () => {
    const raised = {
      from: '2026-07-15',
      gross: minor(520000),
      lines: FIRST.lines,
    };
    const p = template({ versions: [FIRST, raised] });
    expect(versionFor(p, '2026-07-15').gross).toBe(520000);
    expect(versionFor(p, '2026-07-14').gross).toBe(500000);
    expect(versionFor(p, '2025-12-31').gross).toBe(500000);
  });
});

describe('differences', () => {
  it('lets a deposit within 1% of take home pass without a note', () => {
    const p = template();
    expect(paycheckDifference(p, deposit('2026-02-15', 350012))).toBe(12);
    expect(needsUpdate(p, deposit('2026-02-15', 350012))).toBe(false);
    expect(needsUpdate(p, deposit('2026-02-15', 353500))).toBe(false);
    expect(needsUpdate(p, deposit('2026-02-15', 346500))).toBe(false);
  });

  it('asks to update when a deposit is more than 1% off', () => {
    const p = template();
    expect(needsUpdate(p, deposit('2026-11-15', 353501))).toBe(true);
    expect(needsUpdate(p, deposit('2026-11-15', 340000))).toBe(true);
  });
});

describe('withPaychecks', () => {
  it('shows a paycheck as gross pay in and each deduction out, adding up to the deposit', () => {
    const pay = deposit('2026-02-15', 350000);
    const coffee = { ...deposit('2026-02-16', -450, 'Blue Bottle'), subcategoryId: 'sub-coffee' };
    const { flows, sources } = withPaychecks([pay, coffee], [template()], {
      currency: 'USD',
      rsuIncomeId: SUB.rsu,
    });
    expect(flows.map((t) => [t.merchant, t.amount, t.subcategoryId])).toEqual([
      ['Example Co Payroll', 500000, SUB.pay],
      ['Federal tax', -80000, SUB.tax],
      ['Social Security', -31000, SUB.tax],
      ['401k', -30000, SUB.retire],
      ['Medical', -9000, SUB.medical],
      ['Blue Bottle', -450, 'sub-coffee'],
    ]);
    expect(sum(flows.filter((t) => sources.get(t.id) === pay.id))).toBe(pay.amount);
    // Real transactions keep their own id and aren't in `sources`.
    expect(flows.at(-1)?.id).toBe(coffee.id);
    expect(sources.has(coffee.id)).toBe(false);
    expect(flows.every((t) => t.date === pay.date || t.id === coffee.id)).toBe(true);
  });

  it('puts a small difference into gross pay, so every paycheck shows the same deductions', () => {
    const { flows } = withPaychecks([deposit('2026-02-15', 350037)], [template()], {
      currency: 'USD',
      rsuIncomeId: SUB.rsu,
    });
    expect(flows[0]?.amount).toBe(500037);
    expect(flows.slice(1).map((t) => t.amount)).toEqual([-80000, -31000, -30000, -9000]);
    expect(sum(flows)).toBe(350037);
  });

  it('leaves money out, and other merchants, as they are', () => {
    const refund = deposit('2026-02-15', -2000);
    const other = deposit('2026-02-15', 350000, 'Other Payroll');
    const { flows } = withPaychecks([refund, other], [template()], {
      currency: 'USD',
      rsuIncomeId: SUB.rsu,
    });
    expect(flows).toEqual([refund, other]);
  });

  it('counts shares withheld for taxes as RSU Income and Taxes of the same amount', () => {
    const p = template({
      vests: [
        {
          id: 'v1',
          date: '2026-03-01',
          lines: [
            { name: 'Federal tax', amount: minor(220000), subcategoryId: SUB.tax },
            { name: 'Medicare', amount: minor(14500), subcategoryId: SUB.tax },
          ],
        },
      ],
    });
    const { flows, sources } = withPaychecks([], [p], { currency: 'USD', rsuIncomeId: SUB.rsu });
    expect(flows.map((t) => [t.merchant, t.amount, t.subcategoryId, t.date])).toEqual([
      ['Share vest', 234500, SUB.rsu, '2026-03-01'],
      ['Federal tax', -220000, SUB.tax, '2026-03-01'],
      ['Medicare', -14500, SUB.tax, '2026-03-01'],
    ]);
    expect(sum(flows)).toBe(0);
    expect([...sources.values()]).toEqual([null, null, null]);
    expect(flows.every((t) => t.accountId === 'paycheck:p1' && t.householdId === 'h1')).toBe(true);
  });
});

describe('check-ins', () => {
  const year = ['2026-01-15', '2026-01-31', '2026-02-15', '2026-02-28'];

  it('spreads a difference over the paychecks since the start of the year, to the cent', () => {
    const deposits = year.map((date) => deposit(date, 350000));
    // 4 paychecks recorded $3,200 of federal tax; the stub says $3,200.10.
    const p = template({
      checkIns: [
        { id: 'c1', date: '2026-02-28', ytd: [{ name: 'Federal tax', amount: minor(320010) }] },
      ],
    });
    const adjustments = checkInAdjustments(p, deposits);
    expect(deposits.map((d) => adjustments.get(d.id)?.get('federal tax') ?? 0)).toEqual([
      3, 3, 2, 2,
    ]);
    const { flows } = withPaychecks(deposits, [p], { currency: 'USD', rsuIncomeId: SUB.rsu });
    const federal = flows.filter((t) => t.merchant === 'Federal tax');
    expect(sum(federal)).toBe(-320010);
    // Cash still matches the deposits.
    expect(sum(flows)).toBe(4 * 350000);
  });

  it('spreads a later check-in only over the paychecks since the one before', () => {
    const deposits = year.map((date) => deposit(date, 350000));
    const p = template({
      checkIns: [
        { id: 'c2', date: '2026-02-28', ytd: [{ name: 'Federal tax', amount: minor(321000) }] },
        { id: 'c1', date: '2026-01-31', ytd: [{ name: 'Federal tax', amount: minor(160400) }] },
      ],
    });
    const adjustments = checkInAdjustments(p, deposits);
    // Jan: +$4 over 2 paychecks. Feb: the year to date is $10 more than recorded, over Feb's 2.
    expect(deposits.map((d) => adjustments.get(d.id)?.get('federal tax') ?? 0)).toEqual([
      200, 200, 300, 300,
    ]);
  });

  it('counts share vest taxes as already paid', () => {
    const deposits = year.map((date) => deposit(date, 350000));
    const p = template({
      vests: [
        {
          id: 'v1',
          date: '2026-02-01',
          lines: [{ name: 'Federal tax', amount: minor(220000), subcategoryId: SUB.tax }],
        },
      ],
      checkIns: [
        { id: 'c1', date: '2026-02-28', ytd: [{ name: 'Federal tax', amount: minor(540000) }] },
      ],
    });
    const adjustments = checkInAdjustments(p, deposits);
    expect(deposits.every((d) => !adjustments.get(d.id)?.get('federal tax'))).toBe(true);
  });

  it('adds a line a paycheck doesn’t have, with the category it has elsewhere', () => {
    const deposits = year.slice(0, 2).map((date) => deposit(date, 350000));
    const p = template({
      vests: [
        {
          id: 'v1',
          date: '2026-01-20',
          lines: [{ name: 'City tax', amount: minor(10000), subcategoryId: SUB.tax }],
        },
      ],
      checkIns: [
        { id: 'c1', date: '2026-01-31', ytd: [{ name: 'City tax', amount: minor(14000) }] },
      ],
    });
    const [first] = deposits;
    if (!first) throw new Error('no deposit');
    const breakdown = paycheckBreakdown(p, first, checkInAdjustments(p, deposits));
    expect(breakdown.lines.at(-1)).toEqual({
      name: 'City tax',
      amount: 2000,
      subcategoryId: SUB.tax,
    });
    expect(breakdown.gross).toBe(500000 + 2000);
  });

  it('leaves other years, and paychecks after the check-in, alone', () => {
    const deposits = [
      deposit('2025-12-31', 350000),
      ...year.map((date) => deposit(date, 350000)),
      deposit('2026-03-15', 350000),
    ];
    const p = template({
      checkIns: [
        { id: 'c1', date: '2026-02-28', ytd: [{ name: 'Federal tax', amount: minor(330000) }] },
      ],
    });
    const adjustments = checkInAdjustments(p, deposits);
    expect(deposits.map((d) => adjustments.get(d.id)?.get('federal tax') ?? 0)).toEqual([
      0, 2500, 2500, 2500, 2500, 0,
    ]);
  });
});

describe('guessLineKey', () => {
  it.each([
    ['Federal Withholding', 'taxes'],
    ['State Tax - CA', 'taxes'],
    ['OASDI', 'taxes'],
    ['Medicare', 'taxes'],
    ['Social Security', 'taxes'],
    ['CA SDI', 'taxes'],
    ['Paid Family Leave', 'taxes'],
    ['*EE - Medical Pretax', 'medical'],
    ['*EE - Dental Pretax', 'medical'],
    ['Vision', 'medical'],
    ['FSA', 'medical'],
    ['*401k', 'retirement'],
    ['Roth 401(k)', 'retirement'],
    ['HSA', 'retirement'],
    ['ESPP March to September', 'brokerage'],
    ['ESPP Refund', 'brokerage'],
    ['Voluntary Employee Life AD&D', 'insurance'],
    ['Long term disability', 'insurance'],
    ['Gym', 'miscellaneous'],
  ])('%s → %s', (name, key) => {
    expect(guessLineKey(name)).toBe(key);
  });
});
