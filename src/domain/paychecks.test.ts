import { describe, expect, it } from 'vitest';
import type { Transaction } from './model';
import { minor } from './money';
import {
  benefits,
  checkInAdjustments,
  checkInChanges,
  needsUpdate,
  noParts,
  paycheckBreakdown,
  paycheckDifference,
  paycheckOffers,
  setupDeposits,
  shareTaxes,
  total,
  versionFor,
  withPaychecks,
  type CheckIn,
  type DeductionSubcategories,
  type PaycheckTemplate,
  type PayVersion,
} from './paychecks';

const SUBS: DeductionSubcategories = {
  gross: 'sub-pay',
  taxes: 'sub-tax',
  retirement: 'sub-401k',
  healthSavings: 'sub-hsa',
  espp: 'sub-equity',
  benefits: 'sub-insurance',
};

// Made-up pay: $6,000 gross; $1,200 tax, $500 401(k), $100 HSA, $200 ESPP; $3,800 take home,
// so $200 of benefits.
const FIRST: PayVersion = {
  from: '2026-01-15',
  gross: minor(600000),
  takeHome: minor(380000),
  parts: {
    taxes: [minor(90000), minor(30000)],
    retirement: [minor(50000)],
    healthSavings: [minor(10000)],
    espp: [minor(25000), minor(-5000)],
  },
};

function template(overrides: Partial<PaycheckTemplate> = {}): PaycheckTemplate {
  return {
    id: 'p1',
    householdId: 'h1',
    name: 'Example Co',
    merchantKey: 'example co payroll',
    versions: [FIRST],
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
    subcategoryId: 'sub-pay',
    categorySource: 'rule',
    oneOff: false,
    note: null,
    dedupKey: `k${String(next)}`,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

const sum = (flows: readonly { amount: number }[]) => flows.reduce((t, f) => t + f.amount, 0);
const checkIn = (date: string, values: Partial<CheckIn>): CheckIn => ({
  id: `c-${date}`,
  date,
  ytd: {},
  restrictive: null,
  offset: null,
  ...values,
});

describe('templates', () => {
  it('adds up each total, and works out benefits as the rest', () => {
    expect(total(FIRST.parts.taxes)).toBe(120000);
    expect(total(FIRST.parts.espp)).toBe(20000);
    expect(benefits(FIRST)).toBe(20000);
    expect(total(noParts().taxes)).toBe(0);
  });

  it('uses the newest version from before the paycheck, and the first for older ones', () => {
    const raised = { ...FIRST, from: '2026-07-15', gross: minor(620000) };
    const p = template({ versions: [FIRST, raised] });
    expect(versionFor(p, '2026-07-15').gross).toBe(620000);
    expect(versionFor(p, '2026-07-14').gross).toBe(600000);
    expect(versionFor(p, '2025-12-31').gross).toBe(600000);
  });
});

describe('differences', () => {
  it('lets a deposit within 1% of take home pass without a note', () => {
    const p = template();
    expect(paycheckDifference(p, deposit('2026-02-15', 380012))).toBe(12);
    expect(needsUpdate(p, deposit('2026-02-15', 383800))).toBe(false);
    expect(needsUpdate(p, deposit('2026-02-15', 376200))).toBe(false);
  });

  it('asks to update when a deposit is more than 1% off', () => {
    const p = template();
    expect(needsUpdate(p, deposit('2026-11-15', 383801))).toBe(true);
    expect(needsUpdate(p, deposit('2026-11-15', 370000))).toBe(true);
  });
});

describe('withPaychecks', () => {
  it('shows a paycheck as gross pay in and each total out, adding up to the deposit', () => {
    const pay = deposit('2026-02-15', 380000);
    const coffee = { ...deposit('2026-02-16', -450, 'Blue Bottle'), subcategoryId: 'sub-coffee' };
    const { flows, sources } = withPaychecks([pay, coffee], [template()], {
      currency: 'USD',
      subcategories: SUBS,
    });
    expect(flows.map((t) => [t.merchant, t.amount, t.subcategoryId])).toEqual([
      ['Example Co Payroll', 600000, 'sub-pay'],
      ['Taxes', -120000, SUBS.taxes],
      ['401(k)', -50000, SUBS.retirement],
      ['HSA', -10000, SUBS.healthSavings],
      ['ESPP', -20000, SUBS.espp],
      ['Benefits', -20000, SUBS.benefits],
      ['Blue Bottle', -450, 'sub-coffee'],
    ]);
    expect(sum(flows.filter((t) => sources.get(t.id) === pay.id))).toBe(pay.amount);
    expect(flows.at(-1)).toBe(coffee);
    expect(sources.has(coffee.id)).toBe(false);
  });

  it('counts gross pay as Paychecks when the deposit is uncategorized', () => {
    const pay = { ...deposit('2026-02-15', 380000), subcategoryId: null };
    const income = { ...deposit('2026-02-28', 380000), subcategoryId: 'sub-bonus' };
    const { flows } = withPaychecks([pay, income], [template()], {
      currency: 'USD',
      subcategories: { ...SUBS, gross: 'sub-paychecks' },
    });
    expect(flows.filter((t) => t.id.endsWith('#gross')).map((t) => t.subcategoryId)).toEqual([
      'sub-paychecks',
      'sub-bonus',
    ]);
  });

  it('puts a small difference into gross pay, so every paycheck shows the same deductions', () => {
    const { flows } = withPaychecks([deposit('2026-02-15', 380037)], [template()], {
      currency: 'USD',
      subcategories: SUBS,
    });
    expect(flows[0]?.amount).toBe(600037);
    expect(flows.slice(1).map((t) => t.amount)).toEqual([-120000, -50000, -10000, -20000, -20000]);
  });

  it('leaves out totals that are $0', () => {
    const lean: PayVersion = {
      ...FIRST,
      takeHome: minor(410000),
      parts: { ...noParts(), taxes: [minor(120000)], retirement: [minor(50000)] },
      gross: minor(600000),
    };
    const { flows } = withPaychecks(
      [deposit('2026-02-15', 410000)],
      [template({ versions: [lean] })],
      {
        currency: 'USD',
        subcategories: SUBS,
      },
    );
    expect(flows.map((t) => t.merchant)).toEqual([
      'Example Co Payroll',
      'Taxes',
      '401(k)',
      'Benefits',
    ]);
  });

  it('leaves money out, and other merchants, as they are', () => {
    const refund = deposit('2026-02-15', -2000);
    const other = deposit('2026-02-15', 380000, 'Other Payroll');
    const { flows } = withPaychecks([refund, other], [template()], {
      currency: 'USD',
      subcategories: SUBS,
    });
    expect(flows).toEqual([refund, other]);
  });

  it('counts taxes paid in shares as Equity and Taxes of the same amount, at the check-in', () => {
    const p = template({
      checkIns: [checkIn('2026-06-30', { restrictive: minor(1000000), offset: minor(600000) })],
    });
    const { flows, sources } = withPaychecks([], [p], { currency: 'USD', subcategories: SUBS });
    expect(flows.map((t) => [t.merchant, t.amount, t.subcategoryId, t.date])).toEqual([
      ['Shares for taxes', 400000, SUBS.espp, '2026-06-30'],
      ['Taxes', -400000, SUBS.taxes, '2026-06-30'],
    ]);
    expect(sum(flows)).toBe(0);
    expect([...sources.values()]).toEqual([null, null]);
    expect(flows.every((t) => t.accountId === 'paycheck:p1')).toBe(true);
  });
});

describe('check-ins', () => {
  const year = ['2026-01-15', '2026-01-31', '2026-02-15', '2026-02-28'];
  const taxesOf = (p: PaycheckTemplate, deposits: Transaction[]) => {
    const adjustments = checkInAdjustments(p, deposits);
    return deposits.map((d) => adjustments.get(d.id)?.taxes ?? 0);
  };

  it('spreads a difference over the paychecks since the start of the year, to the cent', () => {
    const deposits = year.map((date) => deposit(date, 380000));
    // 4 paychecks recorded $4,800 of tax; the stub says $4,800.10.
    const p = template({ checkIns: [checkIn('2026-02-28', { ytd: { taxes: minor(480010) } })] });
    expect(taxesOf(p, deposits)).toEqual([3, 3, 2, 2]);
    const { flows } = withPaychecks(deposits, [p], { currency: 'USD', subcategories: SUBS });
    expect(sum(flows.filter((t) => t.merchant === 'Taxes'))).toBe(-480010);
    expect(sum(flows)).toBe(4 * 380000);
  });

  it('spreads a later check-in only over the paychecks since the one before', () => {
    const deposits = year.map((date) => deposit(date, 380000));
    const p = template({
      checkIns: [
        checkIn('2026-02-28', { ytd: { taxes: minor(481000) } }),
        checkIn('2026-01-31', { ytd: { taxes: minor(240400) } }),
      ],
    });
    expect(taxesOf(p, deposits)).toEqual([200, 200, 300, 300]);
  });

  it('takes taxes paid in shares out of the year’s taxes', () => {
    const deposits = year.map((date) => deposit(date, 380000));
    const p = template({
      checkIns: [
        checkIn('2026-02-28', {
          ytd: { taxes: minor(880000) },
          restrictive: minor(1000000),
          offset: minor(600000),
        }),
      ],
    });
    expect(taxesOf(p, deposits)).toEqual([0, 0, 0, 0]);
    expect(shareTaxes(p)).toEqual([{ date: '2026-02-28', amount: 400000 }]);
  });

  it('counts only what vested since the last check-in that year', () => {
    const p = template({
      checkIns: [
        checkIn('2025-12-31', { restrictive: minor(900000), offset: minor(500000) }),
        checkIn('2026-03-31', { restrictive: minor(1000000), offset: minor(600000) }),
        checkIn('2026-06-30', { restrictive: minor(2000000), offset: minor(1200000) }),
      ],
    });
    expect(shareTaxes(p)).toEqual([
      { date: '2025-12-31', amount: 400000 },
      { date: '2026-03-31', amount: 400000 },
      { date: '2026-06-30', amount: 400000 },
    ]);
  });

  it('checks only what the stub was asked for, and leaves other years and later paychecks', () => {
    const deposits = [
      deposit('2025-12-31', 380000),
      ...year.map((date) => deposit(date, 380000)),
      deposit('2026-03-15', 380000),
    ];
    const p = template({
      checkIns: [checkIn('2026-02-28', { ytd: { retirement: minor(210000) } })],
    });
    const adjustments = checkInAdjustments(p, deposits);
    expect(deposits.map((d) => adjustments.get(d.id)?.retirement ?? 0)).toEqual([
      0, 2500, 2500, 2500, 2500, 0,
    ]);
    expect(deposits.every((d) => adjustments.get(d.id)?.taxes === undefined)).toBe(true);
    const breakdown = paycheckBreakdown(p, deposits[1] ?? deposit('x', 0), adjustments, SUBS);
    expect(breakdown.gross).toBe(600000 + 2500);
  });

  it('says what a check-in would change before it’s saved', () => {
    const deposits = year.map((date) => deposit(date, 380000));
    const draft = checkIn('2026-02-28', {
      ytd: { taxes: minor(890000), retirement: minor(200000) },
      restrictive: minor(1000000),
      offset: minor(600000),
    });
    expect(checkInChanges(template(), deposits, draft)).toEqual({
      paychecks: 4,
      differences: { taxes: 10000 },
      shareTaxes: 400000,
    });
  });
});

describe('finding paychecks to set up', () => {
  const other = (date: string, cents: number, merchant: string, subcategoryId: string | null) => ({
    ...deposit(date, cents, merchant),
    subcategoryId,
  });

  it('offers set-up for deposits in Paychecks, or that say payroll, without a template', () => {
    const inPaychecks = other('2026-11-30', 380000, 'Acme', 'sub-pay');
    const sayPayroll = other('2026-11-15', 380000, 'Example Co Payroll', null);
    const notPay = other('2026-11-20', 5000, 'Venmo', 'sub-other');
    const spent = other('2026-11-21', -5000, 'Payroll Cafe', 'sub-pay');
    const transactions = [inPaychecks, sayPayroll, notPay, spent];
    expect(paycheckOffers(transactions, [], 'sub-pay').map((t) => t.id)).toEqual([
      inPaychecks.id,
      sayPayroll.id,
    ]);
    // Example Co is set up: its deposits aren't offered.
    expect(paycheckOffers(transactions, [template()], 'sub-pay').map((t) => t.id)).toEqual([
      inPaychecks.id,
    ]);
  });

  it('lists deposits to set up from: paychecks first, newest first, then other money in', () => {
    const older = other('2026-11-15', 380000, 'Acme', 'sub-pay');
    const newer = other('2026-11-30', 380000, 'Acme', 'sub-pay');
    const refund = other('2026-12-01', 2000, 'Shop', null);
    const set = deposit('2026-12-02', 380000);
    const spent = other('2026-12-03', -100, 'Shop', null);
    const all = [older, refund, newer, set, spent];
    expect(setupDeposits(all, [template()], null, 'sub-pay').map((t) => t.id)).toEqual([
      newer.id,
      older.id,
      refund.id,
    ]);
    // Updating a template: only its own deposits.
    expect(setupDeposits(all, [template()], template(), 'sub-pay').map((t) => t.id)).toEqual([
      set.id,
    ]);
  });
});
