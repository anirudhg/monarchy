import { describe, expect, it } from 'vitest';
import { normalizeMerchant } from './merchant';

describe('normalizeMerchant', () => {
  it.each([
    ['SQ *BLUE BOTTLE COFFEE', 'Blue Bottle Coffee'],
    ['TST* SUPER DUPER BURGERS', 'Super Duper Burgers'],
    ["TRADER JOE'S #123", "Trader Joe's"],
    ['WHOLE FOODS MARKET #10234 SAN FRANCISCO CA', 'Whole Foods Market'],
    ['TARGET 00012345 SAN MATEO CA', 'Target'],
    ['UBER   *TRIP HELP.UBER.COM CA', 'Uber Trip'],
    ['AMAZON MKTPL*AB12CD34E', 'Amazon Mktpl'],
    ['NETFLIX.COM', 'Netflix'],
    ['PG&E WEBRECURRING           PPD ID: 9876543210', 'PG&E Webrecurring'],
    ['ACME CORP       PAYROLL                    PPD ID: 1234567890', 'Acme Corp Payroll'],
    ['Online Transfer to SAV ...4321 transaction#: 12345678901', 'Online Transfer to Sav ...4321'],
    ['DELTA AIR LINES ATLANTA, GA', 'Delta Air Lines'],
    ['CHECK 1042', 'Check'],
    ['AUTOPAY PAYMENT - THANK YOU', 'Autopay Payment - Thank You'],
    ['CVS/PHARMACY #01234', 'CVS/Pharmacy'],
  ])('%j → %j', (input, expected) => {
    expect(normalizeMerchant(input)).toBe(expected);
  });

  it('never returns an empty name for a non-empty description', () => {
    expect(normalizeMerchant('#12345')).not.toBe('');
  });

  it('is stable: normalizing twice gives the same result', () => {
    for (const input of ['SQ *BLUE BOTTLE COFFEE', 'TARGET 00012345 SAN MATEO CA']) {
      const once = normalizeMerchant(input);
      expect(normalizeMerchant(once)).toBe(once);
    }
  });
});
