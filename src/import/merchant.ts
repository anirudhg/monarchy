/**
 * Turn a bank description into a readable merchant name for display and
 * rule matching: "SQ *BLUE BOTTLE COFFEE #123 SAN FRANCISCO CA" → "Blue Bottle Coffee".
 *
 * Best effort and deliberately conservative: when unsure, keep words. The raw
 * description is always kept on the transaction, and duplicate detection never
 * uses this (so improving it later can't create duplicates).
 */
import { brandFor } from './brands';

// Bank wording before the merchant name.
const BANK_PREFIXES = [
  /^POS (DEBIT|PURCHASE)\s+/i,
  /^DEBIT CARD PURCHASE\s+/i,
  /^CHECKCARD\s+\d{4}\s+/i,
  /^RECURRING PAYMENT AUTHORIZED ON \d{2}\/\d{2}\s+/i,
  /^PURCHASE AUTHORIZED ON \d{2}\/\d{2}\s+/i,
];

// Payment processor prefixes that come before the real merchant name.
const PROCESSOR_PREFIXES = [
  /^SQ\s*\*\s*/i, // Square
  /^TST\s*\*\s*/i, // Toast
  /^SP\s+\*?\s*/i, // Shopify
  /^PY\s*\*\s*/i,
  /^PAYPAL\s*\*\s*/i,
  /^GOOGLE\s*\*\s*/i,
];

/**
 * Bump when cleanup changes (a brand added, a rule fixed), so names already
 * stored are cleaned up again. See storage/merchants.ts.
 */
export const MERCHANT_CLEANUP_VERSION = 4;

const US_STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY';

// Words that are all-caps abbreviations, kept uppercase after title-casing.
const KEEP_UPPER = new Set([
  'ATM',
  'ACH',
  'USA',
  'US',
  'UK',
  'TV',
  'PG&E',
  'CVS',
  'IKEA',
  'AT&T',
  'HBO',
  'BP',
  'DMV',
  'IRS',
]);
const SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'at', 'a', 'an', 'in', 'on', 'to']);

function titleCase(text: string): string {
  return text
    .toLowerCase()
    .split(' ')
    .map((word, i) => {
      if (KEEP_UPPER.has(word.toUpperCase())) return word.toUpperCase();
      if (word.includes('/')) {
        return word
          .split('/')
          .map((part) =>
            KEEP_UPPER.has(part.toUpperCase()) ? part.toUpperCase() : titleCase(part),
          )
          .join('/');
      }
      if (i > 0 && SMALL_WORDS.has(word)) return word;
      // Capitalize the first letter, and letters after ' or - or . (e.g. "joe's" stays "Joe's").
      return word.replace(
        /(^|[-./])([a-z])/g,
        (_m, sep: string, ch: string) => sep + ch.toUpperCase(),
      );
    })
    .join(' ');
}

/** Real descriptions are well under this; cutting there keeps cleanup quick on any file (audit F5). */
const MAX_DESCRIPTION = 300;

/** Drop trailing spaces, `*`, `#` and `-`, without a regex that slows down on long runs. */
function trimSeparators(text: string): string {
  let end = text.length;
  while (end > 0 && ' *#-'.includes(text.charAt(end - 1))) end--;
  return text.slice(0, end);
}

export function normalizeMerchant(description: string): string {
  let text = description.slice(0, MAX_DESCRIPTION).replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // ACH descriptions from Chase checking: "PG&E WEBRECURRING PPD ID: 9876543210".
  text = text.replace(/\s+(PPD|CCD|WEB|TEL)\s+ID:\s*\S+.*$/i, '');
  text = text.replace(/\s+transaction#:\s*\S+.*$/i, '');
  // Wells Fargo card purchases end with a reference and the card: "S386340123456789 CARD 0001".
  text = text.replace(/\s+[SP]\d{8,}\s+CARD\s+\d{4}$/i, '');

  for (const prefix of BANK_PREFIXES) text = text.replace(prefix, '');
  const brand = brandFor(text);
  if (brand) return brand;
  for (const prefix of PROCESSOR_PREFIXES) text = text.replace(prefix, '');
  const processed = brandFor(text);
  if (processed) return processed;

  text = text
    // Store numbers and reference codes, and everything after them (usually a location):
    // "#123 SAN FRANCISCO CA", "00012345 SAN MATEO CA", "*AB12CD34E".
    .replace(/\s*\*\s*[A-Z0-9]{6,}$/i, '')
    .replace(/\s+#\s*\d+.*$/, '')
    .replace(/\s+\d{3,}.*$/, '')
    // A trailing location. Conservative, so merchant words aren't eaten:
    // "ATLANTA, GA" (one word before the comma), or a bare state code ("... CA").
    .replace(new RegExp(`\\s+[A-Za-z.]+,\\s*(?:${US_STATES})$`), '')
    .replace(new RegExp(`\\s+(?:${US_STATES})$`), '')
    // Web addresses that banks append ("HELP.UBER.COM").
    .replace(/ [^ ]+\.(COM|NET|ORG|CO)(\/[^ ]*)?$/i, '')
    // A bare domain as the whole name: "NETFLIX.COM" → "NETFLIX".
    .replace(/^([A-Z0-9&'-]+)\.(COM|NET|ORG|CO)$/i, '$1')
    .replace(/\s*\*\s*/g, ' ')
    .trim();
  // Leftover separators.
  text = trimSeparators(text).trim();

  // If cleanup ate everything (e.g. "CHECK 1042"), fall back to the original.
  if (!text) text = description.slice(0, MAX_DESCRIPTION).replace(/\s+/g, ' ').trim();
  return titleCase(text);
}
