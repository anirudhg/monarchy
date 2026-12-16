import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Institution } from '../domain/model';
import { BankLogo, monogram } from './BankLogo';

describe('BankLogo', () => {
  it.each<Institution>(['chase', 'amex', 'wells-fargo'])('draws the %s logo', (institution) => {
    const { container } = render(<BankLogo institution={institution} name="Card" />);
    const badge = container.querySelector('.bank-logo');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(badge?.querySelector('svg path')?.getAttribute('d')).toMatch(/^M/);
    expect(badge?.textContent).toBe('');
  });

  it('gives other banks the first letter of the account’s name', () => {
    const { container } = render(<BankLogo institution="other" name="credit union checking" />);
    const badge = container.querySelector('.bank-logo');
    expect(badge?.querySelector('svg')).toBeNull();
    expect(badge?.textContent).toBe('C');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('monogram', () => {
  it('skips anything before the first letter or digit', () => {
    expect(monogram('  “ally” savings')).toBe('A');
    expect(monogram('1st National')).toBe('1');
    expect(monogram('élan')).toBe('É');
  });

  it('is empty when there’s no letter', () => {
    expect(monogram('••••')).toBe('');
  });
});
