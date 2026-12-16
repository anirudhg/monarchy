import { describe, expect, it } from 'vitest';
import { BRANDS } from './brands';
import { normalizeMerchant } from './merchant';

describe('normalizeMerchant', () => {
  it.each([
    ['SQ *BLUE BOTTLE COFFEE', 'Blue Bottle Coffee'],
    ['TST* SUPER DUPER BURGERS', 'Super Duper Burgers'],
    ["TRADER JOE'S #123", "Trader Joe's"],
    ['WHOLE FOODS MARKET #10234 SAN FRANCISCO CA', 'Whole Foods'],
    ['TARGET 00012345 SAN MATEO CA', 'Target'],
    ['UBER   *TRIP HELP.UBER.COM CA', 'Uber'],
    ['AMAZON MKTPL*AB12CD34E', 'Amazon'],
    ['NETFLIX.COM', 'Netflix'],
    ['PG&E WEBRECURRING           PPD ID: 9876543210', 'PG&E Webrecurring'],
    ['ACME CORP       PAYROLL                    PPD ID: 1234567890', 'Acme Corp Payroll'],
    ['Online Transfer to SAV ...4321 transaction#: 12345678901', 'Online Transfer to Sav ...4321'],
    ['DELTA AIR LINES ATLANTA, GA', 'Delta Air Lines'],
    ['CHECK 1042', 'Check'],
    ['AUTOPAY PAYMENT - THANK YOU', 'Autopay Payment - Thank You'],
    ['CVS/PHARMACY #01234', 'CVS'],
    // Wells Fargo: bank wording first, a card reference last.
    [
      'PURCHASE AUTHORIZED ON 12/06 BLUE BOTTLE COFFEE OAKLAND CA S386340123456789 CARD 0001',
      'Blue Bottle Coffee Oakland',
    ],
    ['PURCHASE AUTHORIZED ON 11/26 SAFEWAY #1234 OAKLAND CA P000000123456789 CARD 0001', 'Safeway'],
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

// Made-up examples of how banks spell big brands.
const BRAND_EXAMPLES: [string, string][] = [
  ['AMZN Mktp US*AB1CD2EF3', 'Amazon'],
  ['AMAZON.COM*XY9ZW8VU7 AMZN.COM/BILL WA', 'Amazon'],
  ['AMAZON MARKETPLACE', 'Amazon'],
  ['AMZN DIGITAL*AB12CD34', 'Amazon'],
  ['AMAZON PRIME*AB1CD2EF3', 'Amazon Prime'],
  ['APPLE.COM/BILL', 'Apple'],
  ['APPLE.COM/BILL 866-712-7753 CA', 'Apple'],
  ['WHOLEFDS MKT 10234', 'Whole Foods'],
  ['WHOLE FOODS MKT #123', 'Whole Foods'],
  ['COSTCO WHSE #0123 SAN FRANCISCO CA', 'Costco'],
  ['COSTCO GAS #0123', 'Costco Gas'],
  ['UBER *ONE MEMBERSHIP', 'Uber One'],
  ['UBER ONE HELP.UBER.COM', 'Uber One'],
  ['UBER *EATS PENDING', 'Uber Eats'],
  ['UBER EATS HELP.UBER.COM', 'Uber Eats'],
  ['UBER *TRIP', 'Uber'],
  ['LYFT *RIDE TUE 8PM', 'Lyft'],
  ['DD *DOORDASH CHIPOTLE', 'DoorDash'],
  ['DOORDASH*DASHPASS', 'DoorDash'],
  ['GRUBHUB*SUPERDUPER', 'Grubhub'],
  ['INSTACART*SUBSCRIPTION', 'Instacart'],
  ['NETFLIX INC', 'Netflix'],
  ['NYTIMES.COM NY TIMES(800)555-0100', 'New York Times'],
  ['NYT *DIGITAL SUBSCRIPTION', 'New York Times'],
  ['HLU*HULUPLUS 888-555-0100', 'Hulu'],
  ['CLEAR CLEARME.COM NEW YORK', 'Clear'],
  ['CLEAR *CLEARME.COM', 'Clear'],
  ['SPOTIFY USA', 'Spotify'],
  ['SPOTIFY P1A2B3C4D5', 'Spotify'],
  ['HULU 877-824-4858 CA', 'Hulu'],
  ['DISNEY PLUS 888-905-7888', 'Disney+'],
  ['GOOGLE *YOUTUBEPREMIUM', 'YouTube'],
  ['STARBUCKS STORE 12345', 'Starbucks'],
  ["MCDONALD'S F12345", "McDonald's"],
  ['CHIPOTLE ONLINE', 'Chipotle'],
  ['TARGET T-1234 SAN FRANCISCO CA', 'Target'],
  ['TARGET.COM *', 'Target'],
  ['WAL-MART #1234', 'Walmart'],
  ['WM SUPERCENTER #1234', 'Walmart'],
  ['WALMART.COM AA', 'Walmart'],
  ['TRADER JOE S #123 QPS', "Trader Joe's"],
  ['SAFEWAY #1234', 'Safeway'],
  ['KROGER #123', 'Kroger'],
  ['CVS/PHARMACY #01234', 'CVS'],
  ['WALGREENS #12345', 'Walgreens'],
  ['THE HOME DEPOT #1234', 'Home Depot'],
  ['LOWES #01234*', "Lowe's"],
  ['BESTBUY 00012345', 'Best Buy'],
  ['SHELL OIL 57444123456', 'Shell'],
  ['CHEVRON 0201234', 'Chevron'],
  ['EXXONMOBIL 4512345', 'ExxonMobil'],
  ['DUNKIN #345678', "Dunkin'"],
  ['AIRBNB * HMABCD1234', 'Airbnb'],
  ['ETSY.COM*SOMESHOP', 'Etsy'],
  ['EBAY O*12-34567-89012', 'eBay'],
  ['COMCAST CALIFORNIA 800-266-2278', 'Xfinity'],
  ['VZWRLSS*APOCC VISB', 'Verizon'],
  ['ATT*BILL PAYMENT', 'AT&T'],
  ['T-MOBILE*AUTO PAY', 'T-Mobile'],
  ['SOUTHWES 5262345678901', 'Southwest Airlines'],
  ['POS DEBIT WHOLEFDS MKT 10234', 'Whole Foods'],
  ['PAYPAL *NETFLIX', 'Netflix'],
];

describe('known brands', () => {
  it.each(BRAND_EXAMPLES)('%j → %j', (input, expected) => {
    expect(normalizeMerchant(input)).toBe(expected);
  });

  it('has an example for every brand', () => {
    const named = new Set(BRAND_EXAMPLES.map(([, name]) => name));
    expect(BRANDS.map((b) => b.name).filter((name) => !named.has(name))).toEqual([]);
  });

  it.each([
    ['TARGETED ADS INC', 'Targeted Ads Inc'],
    ['UBERTI ARMS', 'Uberti Arms'],
    ['SHELLYS DINER', 'Shellys Diner'],
    ['AMAZONIA CAFE', 'Amazonia Cafe'],
    ['COSTCOFFEE ROASTERS', 'Costcoffee Roasters'],
  ])('leaves look-alikes alone: %j → %j', (input, expected) => {
    expect(normalizeMerchant(input)).toBe(expected);
  });

  it('is stable: a brand name cleans up to itself', () => {
    for (const { name } of BRANDS) expect(normalizeMerchant(name)).toBe(name);
  });
});

describe('payment apps', () => {
  it.each([
    ['Zelle payment to Jane Doe 12345678', 'Zelle Payment to Jane Doe'],
    ['Zelle payment from John Roe 87654321', 'Zelle Payment From John Roe'],
    ['VENMO *JANE DOE', 'Venmo Jane Doe'],
  ])('keeps who was paid: %j → %j', (input, expected) => {
    expect(normalizeMerchant(input)).toBe(expected);
  });
});

describe('hostile descriptions (audit F5)', () => {
  it.each([
    ['A' + '-'.repeat(40_000) + 'B'],
    ['A ' + '.COM/'.repeat(8_000) + ' B'],
    ['A' + ' 1'.repeat(20_000)],
    ['x'.repeat(50_000)],
  ])('cleans a 40,000-character description quickly', (description) => {
    const start = performance.now();
    normalizeMerchant(description);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
