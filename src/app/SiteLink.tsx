import { siteHref } from './device';

/** A link to a page on another site, drawn as a button: Safari on iOS, a new tab elsewhere. */
export function SiteLink({
  host,
  path,
  label,
  inSafari,
}: {
  host: string;
  path: string;
  label: string;
  inSafari: boolean;
}) {
  const href = siteHref(host, path, inSafari);
  // Safari is a separate app, so the link needs no new tab.
  return inSafari ? (
    <a className="button" href={href}>
      {label} ↗
    </a>
  ) : (
    <a className="button" href={href} target="_blank" rel="noreferrer">
      {label} ↗
    </a>
  );
}
