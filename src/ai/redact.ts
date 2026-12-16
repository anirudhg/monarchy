/**
 * What of a merchant name may go to AI (decision 0027). Merchant names are cleaned bank text, and
 * cleanup is best effort: some still hold a date, an amount, an account's end, a reference or a
 * person's name. Every name passes through here on its way out, so what's sent matches the
 * README's "What AI sees" whatever cleanup missed.
 */

/** Payments between people name who was paid: only the kind of payment is sent. */
const BETWEEN_PEOPLE: readonly [RegExp, string][] = [
  [/^zelle\b/i, 'Zelle payment'],
  [/^venmo\b/i, 'Venmo'],
  [/^(?:cash ?app|square cash)\b/i, 'Cash App'],
  [/^apple cash\b/i, 'Apple Cash'],
  [/^wire\b/i, 'Wire transfer'],
  [/^ach\b/i, 'ACH transfer'],
];

/** Fields banks add after the name: a reference, a person, a date or time. */
const FIELDS = [
  /\s(?:ref|trn|conf|bnf|ind name|orig co name|desc date|date|time|id|type)\s*[#:].*$/i,
  /\sref\b.*$/i,
];

/** A word with a reference, account end, date or amount in it. */
const NUMBERISH = /\d{3,}|\d[./]\d|[x*.#]{2,}\d|#\d/i;

const MAX_LENGTH = 60;

/** The merchant name to send, or null to send nothing about this merchant. */
export function forAi(merchant: string): string | null {
  let text = merchant.slice(0, 300).replace(/\s+/g, ' ').trim();
  for (const [kind, name] of BETWEEN_PEOPLE) if (kind.test(text)) return name;
  for (const field of FIELDS) text = text.replace(field, '');
  text = text
    .split(' ')
    .filter((word) => !NUMBERISH.test(word))
    .join(' ')
    .slice(0, MAX_LENGTH)
    // Separators a cut field leaves behind ("Mobile Deposit :"). Short text: no slow regex.
    .replace(/[^\p{L}\p{N}]+$/u, '');
  return /\p{L}/u.test(text) ? text : null;
}
