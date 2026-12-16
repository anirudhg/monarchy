import { describe, expect, it } from 'vitest';
import { forAi } from './redact';

describe('forAi (audit F1)', () => {
  it.each([
    // Made-up descriptions in the shapes banks use.
    ['Online Transfer to Sav ...4321', 'Online Transfer to Sav'],
    ['Mobile Deposit : Ref Number :123456789', 'Mobile Deposit'],
    ['Foreign Transaction Fee 2.50', 'Foreign Transaction Fee'],
    ['Atm Withdrawal 12/05 Main St', 'Atm Withdrawal Main St'],
    ['Check', 'Check'],
    ['Card Purchase With Pin 12/01 Corner Market', 'Card Purchase With Pin Corner Market'],
    ['Acme Corp Payroll Desc Date:261201 Ind Name:Jane Doe Trn:1', 'Acme Corp Payroll'],
    ['Corner Store XXXXXX1234 Ref #998877', 'Corner Store'],
    ['Corner Store #1042', 'Corner Store'],
  ])('%j → %j', (merchant, expected) => {
    expect(forAi(merchant)).toBe(expected);
  });

  it.each([
    ['Zelle Payment to Jane Doe', 'Zelle payment'],
    ['Zelle payment from John Roe', 'Zelle payment'],
    ['Venmo Jane Doe', 'Venmo'],
    ['Cash App*Jane Doe', 'Cash App'],
    ['Square Cash Jane', 'Cash App'],
    ['Apple Cash Sent Money', 'Apple Cash'],
    ['Wire Type:Wire Out Date:261201 Time:0901 Bnf:Jane Doe ID:123', 'Wire transfer'],
    ['ACH Transfer to Jane Doe', 'ACH transfer'],
  ])(
    'sends a payment between people as its kind only, never who: %j → %j',
    (merchant, expected) => {
      expect(forAi(merchant)).toBe(expected);
    },
  );

  it.each([['Costco'], ['7-Eleven'], ['24 Hour Fitness'], ['Date Night Cafe'], ['3M']])(
    'keeps an ordinary name: %j',
    (merchant) => {
      expect(forAi(merchant)).toBe(merchant);
    },
  );

  it('never sends a digit run, a date or an amount', () => {
    for (const merchant of ['Shop 12345', 'Shop 1/2', 'Shop 3.99', 'Shop ..12', 'Shop **99']) {
      expect(forAi(merchant)).toBe('Shop');
    }
  });

  it('caps a long name and drops one with no letters left', () => {
    expect(forAi('Long '.repeat(40))?.length).toBeLessThanOrEqual(60);
    expect(forAi('123456 #99')).toBeNull();
    expect(forAi('')).toBeNull();
  });
});
