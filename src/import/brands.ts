/**
 * Big brands that banks spell many ways: "AMZN Mktp US*AB1CD2EF3", "AMAZON.COM*XY9ZW8VU7"
 * and "AMAZON MARKETPLACE" are all Amazon.
 *
 * Each pattern is tried, in order, against the start of the description in upper case,
 * after bank prefixes ("POS DEBIT") and again after payment processor prefixes
 * ("PAYPAL *"). The first match wins, so more specific brands come first ("Uber Eats"
 * before "Uber"). Patterns end at a word boundary, so "TARGETED ADS" isn't Target.
 *
 * Payment apps (Zelle, Venmo) are left out on purpose: their text names who was paid.
 *
 * Every brand needs a made-up example in merchant.test.ts. Changing this list renames
 * existing transactions: bump MERCHANT_CLEANUP_VERSION in merchant.ts.
 */
export interface Brand {
  name: string;
  pattern: RegExp;
}

export const BRANDS: readonly Brand[] = [
  { name: 'Amazon Prime', pattern: /^(AMAZON|AMZN) PRIME\b/ },
  {
    name: 'Amazon',
    pattern: /^(AMZN|AMAZON)( ?MKTP| MKTPL| MKTPLACE| MARKETPLACE| RETAIL| DIGITAL|\.COM)\b/,
  },
  { name: 'Apple', pattern: /^APPLE\.COM\b/ },
  { name: 'Whole Foods', pattern: /^(WHOLEFDS|WHOLE FOODS)\b/ },
  { name: 'Costco Gas', pattern: /^COSTCO GAS\b/ },
  { name: 'Costco', pattern: /^COSTCO\b/ },
  { name: 'Uber One', pattern: /^UBER ?\*? ?ONE\b/ },
  { name: 'Uber Eats', pattern: /^UBER ?\*? ?EATS\b/ },
  { name: 'Uber', pattern: /^UBER\b/ },
  { name: 'Lyft', pattern: /^LYFT\b/ },
  { name: 'DoorDash', pattern: /^(DD ?\* ?)?DOORDASH/ },
  { name: 'Grubhub', pattern: /^GRUBHUB/ },
  { name: 'Instacart', pattern: /^INSTACART\b/ },
  { name: 'Netflix', pattern: /^NETFLIX\b/ },
  { name: 'New York Times', pattern: /^(NYTIMES|NYT|NY TIMES|NEW YORK TIMES)\b/ },
  { name: 'Clear', pattern: /^(CLEAR ?\*? ?)?CLEARME\b/ },
  { name: 'Spotify', pattern: /^SPOTIFY\b/ },
  { name: 'Hulu', pattern: /^(HLU ?\*|HULU(PLUS)?\b)/ },
  { name: 'Disney+', pattern: /^DISNEY ?(PLUS\b|\+)/ },
  { name: 'YouTube', pattern: /^YOUTUBE/ },
  { name: 'Starbucks', pattern: /^STARBUCKS\b/ },
  { name: "McDonald's", pattern: /^MCDONALD'?S\b/ },
  { name: 'Chipotle', pattern: /^CHIPOTLE\b/ },
  { name: 'Target', pattern: /^TARGET\b/ },
  { name: 'Walmart', pattern: /^(WAL-?MART|WM SUPERCENTER)\b/ },
  { name: "Trader Joe's", pattern: /^TRADER JOE('?S)?\b/ },
  { name: 'Safeway', pattern: /^SAFEWAY\b/ },
  { name: 'Kroger', pattern: /^KROGER\b/ },
  { name: 'CVS', pattern: /^CVS\b/ },
  { name: 'Walgreens', pattern: /^WALGREENS\b/ },
  { name: 'Home Depot', pattern: /^(THE )?HOME DEPOT\b/ },
  { name: "Lowe's", pattern: /^LOWE'?S\b/ },
  { name: 'Best Buy', pattern: /^BEST ?BUY\b/ },
  { name: 'Shell', pattern: /^SHELL\b/ },
  { name: 'Chevron', pattern: /^CHEVRON\b/ },
  { name: 'ExxonMobil', pattern: /^EXXON ?MOBIL\b/ },
  { name: "Dunkin'", pattern: /^DUNKIN\b/ },
  { name: 'Airbnb', pattern: /^AIRBNB\b/ },
  { name: 'Etsy', pattern: /^ETSY\b/ },
  { name: 'eBay', pattern: /^EBAY\b/ },
  { name: 'Xfinity', pattern: /^(COMCAST|XFINITY)\b/ },
  { name: 'Verizon', pattern: /^(VERIZON|VZWRLSS|VZ WIRELESS)\b/ },
  { name: 'AT&T', pattern: /^(AT&T|ATT\b)/ },
  { name: 'T-Mobile', pattern: /^T-?MOBILE\b/ },
  { name: 'Southwest Airlines', pattern: /^SOUTHWEST?\b/ },
];

/** The brand a description starts with, if it's a known spelling. */
export function brandFor(text: string): string | null {
  const upper = text.replace(/\s+/g, ' ').trim().toUpperCase();
  return BRANDS.find((b) => b.pattern.test(upper))?.name ?? null;
}
