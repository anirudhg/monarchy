/**
 * Money as integer minor units (cents for USD). See
 * docs/decisions/0006-money-as-integer-minor-units.md.
 *
 * Amounts are signed from the household's point of view:
 * negative = money out, positive = money in.
 */

declare const minorBrand: unique symbol;
/** An integer count of a currency's minor unit, e.g. cents. */
export type Minor = number & { readonly [minorBrand]: true };

/** ISO 4217 code, e.g. "USD". */
export type CurrencyCode = string;

export function minor(value: number): Minor {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Not a safe integer amount of minor units: ${String(value)}`);
  }
  return value as Minor;
}

export const ZERO = minor(0);

const exponentCache = new Map<CurrencyCode, number>();

/** Number of minor-unit digits for a currency: USD 2, JPY 0, KWD 3. */
export function minorExponent(currency: CurrencyCode): number {
  let exponent = exponentCache.get(currency);
  if (exponent === undefined) {
    exponent = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits;
    if (exponent === undefined) {
      throw new RangeError(`Unknown minor exponent for ${currency}`);
    }
    exponentCache.set(currency, exponent);
  }
  return exponent;
}

export type ParseResult = { ok: true; value: Minor } | { ok: false; error: string };

const AMOUNT = /^([+-])?(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d+))?([+-])?$/;

/**
 * Parse a decimal amount as written in a bank export or typed by the user,
 * without ever going through a float.
 *
 * Accepts "1234.56", "1,234.56", "-12.30", "12.30-", "(12.30)", "$1.00", "+5".
 * Rejects more decimal places than the currency allows rather than rounding.
 */
export function parseAmount(input: string, currency: CurrencyCode): ParseResult {
  let text = input.trim().replace(/[\s$€£¥]/g, '');
  let negative = false;

  const parenthesized = /^\((.*)\)$/.exec(text);
  if (parenthesized) {
    negative = true;
    text = parenthesized[1] ?? '';
  }

  const match = AMOUNT.exec(text);
  const whole = match?.[2];
  const fraction = match?.[3];
  if (!match || (whole === undefined && fraction === undefined)) {
    return { ok: false, error: `Not an amount: “${input}”` };
  }
  const leading = match[1];
  const trailing = match[4];
  if (leading && trailing) {
    return { ok: false, error: `Amount has 2 signs: “${input}”` };
  }
  if (leading === '-' || trailing === '-') {
    if (negative) return { ok: false, error: `Amount has 2 signs: “${input}”` };
    negative = true;
  }

  const exponent = minorExponent(currency);
  const fractionDigits = fraction ?? '';
  if (fractionDigits.length > exponent) {
    return {
      ok: false,
      error: `Too many decimal places for ${currency} (max ${String(exponent)}): “${input}”`,
    };
  }

  const digits = (whole ?? '0').replaceAll(',', '') + fractionDigits.padEnd(exponent, '0');
  const value = Number(digits);
  if (!Number.isSafeInteger(value) || value > MAX_AMOUNT) {
    return { ok: false, error: `Amount too large: “${input}”` };
  }
  // Avoid producing -0.
  return { ok: true, value: minor(negative && value !== 0 ? -value : value) };
}

/**
 * The most one transaction can be, in minor units: 100 million dollars. Any real statement is far
 * under it, and it keeps totals of up to 900,000 transactions exact (audit F2).
 */
export const MAX_AMOUNT = 10_000_000_000;

export function sum(amounts: Iterable<Minor>): Minor {
  let total = 0;
  for (const amount of amounts) total += amount;
  return minor(total);
}

export function negate(amount: Minor): Minor {
  return minor(amount === 0 ? 0 : 0 - amount);
}

export function abs(amount: Minor): Minor {
  return minor(Math.abs(amount));
}

/** An amount as it's typed into a field ("1234.56", "-0.05"), without going through a float. */
export function amountText(amount: Minor, currency: CurrencyCode): string {
  const exponent = minorExponent(currency);
  const sign = amount < 0 ? '-' : '';
  const digits = String(Math.abs(amount)).padStart(exponent + 1, '0');
  if (exponent === 0) return sign + digits;
  return `${sign}${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/** The most digits an amount field takes: up to $9,999,999,999.99, a safe whole number. */
const MAX_TYPED_DIGITS = 12;

/**
 * An amount typed into a field that fills from the right, like a cash machine: the digits are
 * minor units in every currency, so typing 2, 2, 0 is $2.20. Reads the digits of whatever the field shows, so a
 * digit typed or deleted at the end works on the amount. Null when there's nothing, or only 0.
 */
export function typedAmount(text: string): Minor | null {
  const digits = text.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_TYPED_DIGITS);
  return digits === '' ? null : minor(Number(digits));
}

export interface FormatOptions {
  locale?: string;
  /** Drop the minor digits, e.g. "$1,235" for annual summaries. Rounds half away from zero. */
  whole?: boolean;
  /** Always show a sign, e.g. "+$5.00". */
  signed?: boolean;
  /** Short, for chart axes: "$500", "$1K", "$2.5K". */
  compact?: boolean;
}

/** Format for display. This is the only place minor units become a float. */
export function formatMoney(
  amount: Minor,
  currency: CurrencyCode,
  { locale, whole = false, signed = false, compact = false }: FormatOptions = {},
): string {
  const exponent = minorExponent(currency);
  if (compact) {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }).format(amount / 10 ** exponent);
  }
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : exponent,
    maximumFractionDigits: whole ? 0 : exponent,
    signDisplay: signed ? 'exceptZero' : 'auto',
  });
  return formatter.format(amount / 10 ** exponent);
}
