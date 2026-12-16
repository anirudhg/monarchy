import { BackButton } from './BackButton';
import { isAppleMobile, type DeviceInfo } from './device';
import { SiteLink } from './SiteLink';

/**
 * "Get statements": where each bank keeps its CSV download, as numbered steps like
 * "Set up AI". Its own page, opened from the first-run card on Accounts and from Import, so
 * it's still there when you come back from the bank's site.
 */
export function StatementsGuide({
  backLabel,
  onBack,
  onImport,
  device = navigator,
}: {
  /** The page it goes back to, like "Accounts". */
  backLabel: string;
  onBack: () => void;
  /** Opens Import. Left out when Import is the page underneath. */
  onImport: (() => void) | null;
  device?: DeviceInfo;
}) {
  const inSafari = isAppleMobile(device);
  return (
    <section aria-labelledby="guide-title">
      <BackButton label={backLabel} onBack={onBack} />
      <h1 id="guide-title">Get statements</h1>
      <p className="muted small">
        Download CSV files from your bank’s website, ideally the last 2 years. Bank apps don’t make
        them.
      </p>

      <h2 className="section-title">Chase</h2>
      <ol className="steps" aria-label="Chase">
        <li>
          <strong>Sign in and open an account</strong>
          <SiteLink host="www.chase.com" path="/" label="Open chase.com" inSafari={inSafari} />
        </li>
        <li>
          <strong>Tap Download account activity</strong>
          <span className="muted small">
            Choose Spreadsheet (Excel, CSV). Each file holds up to 1,000 transactions, so download a
            year at a time.
          </span>
        </li>
      </ol>

      <h2 className="section-title">Amex</h2>
      <ol className="steps" aria-label="Amex">
        <li>
          <strong>Sign in and open Statements &amp; Activity</strong>
          <SiteLink
            host="www.americanexpress.com"
            path="/"
            label="Open americanexpress.com"
            inSafari={inSafari}
          />
        </li>
        <li>
          <strong>Pick the dates, then tap Download</strong>
          <span className="muted small">Choose CSV</span>
        </li>
      </ol>

      <h2 className="section-title">Wells Fargo</h2>
      <ol className="steps" aria-label="Wells Fargo">
        <li>
          <strong>Sign in and open an account</strong>
          <SiteLink
            host="www.wellsfargo.com"
            path="/"
            label="Open wellsfargo.com"
            inSafari={inSafari}
          />
        </li>
        <li>
          <strong>Tap Download account activity</strong>
          <span className="muted small">
            Choose Comma delimited. Pick the longest range it offers.
          </span>
        </li>
      </ol>

      <h2 className="section-title">Another bank</h2>
      <ol className="steps" aria-label="Another bank">
        <li>
          <strong>Look for Download or Export</strong>
          <span className="muted small">Choose CSV, not PDF or Quicken</span>
        </li>
        <li>
          <strong>Import it</strong>
          <span className="muted small">
            The first time, Monarchy asks which column is the date, the amount and the description.
          </span>
        </li>
      </ol>

      {inSafari && <p className="muted small">Safari saves downloads in Files, under Downloads.</p>}
      {onImport && (
        <button type="button" onClick={onImport}>
          Import statements
        </button>
      )}
    </section>
  );
}
