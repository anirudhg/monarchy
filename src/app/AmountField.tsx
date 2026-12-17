import { useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';
import { formatMoney, minor, typedAmount, type Minor } from '../domain/money';

type Passed = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'inputMode' | 'type' | 'placeholder'
>;

/**
 * A money field that fills from the right, like a cash machine (Venmo, Cash App, YNAB): typing
 * 2, 2, 0 shows $2.20, with the cents and commas always there. The number pad has no point to
 * find. Digits go in and come off at the end, so the caret stays there.
 */
export function AmountField({
  value,
  currency,
  onChange,
  ...passed
}: Passed & {
  value: Minor | null;
  currency: string;
  onChange: (value: Minor | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const text = value === null ? '' : formatMoney(value, currency);
  const toEnd = () => {
    const input = ref.current;
    if (input && document.activeElement === input) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };
  useLayoutEffect(toEnd, [text]);
  return (
    <input
      {...passed}
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      placeholder={formatMoney(minor(0), currency)}
      value={text}
      onChange={(e) => {
        onChange(typedAmount(e.target.value));
      }}
      onFocus={(e) => {
        passed.onFocus?.(e);
        toEnd();
      }}
      onClick={(e) => {
        passed.onClick?.(e);
        toEnd();
      }}
    />
  );
}
