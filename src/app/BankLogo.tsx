import type { Institution } from '../domain/model';
import { LOGOS } from './bankLogos';

/** The first letter or digit of a name, for a bank without a logo. */
export function monogram(name: string): string {
  return /[\p{L}\p{N}]/u.exec(name)?.[0].toLocaleUpperCase() ?? '';
}

/** The round badge in front of an account's name. The name beside it says the same, so it's hidden from VoiceOver. */
export function BankLogo({ institution, name }: { institution: Institution; name: string }) {
  return (
    <span className="bank-logo" aria-hidden="true">
      {institution === 'other' ? (
        monogram(name)
      ) : (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          <path d={LOGOS[institution]} />
        </svg>
      )}
    </span>
  );
}
