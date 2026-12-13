/**
 * Credits for open data and open photos: links to licences and to the record a destination, facility or place was
 * taken from.
 */

/** The page of a Creative Commons licence ("CC BY-SA 4.0" → its deed), or null for others ("Public domain"). */
export function licenseUrl(license: string): string | null {
  const s = license.trim();
  if (/^cc0\b/i.test(s)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const m = /^cc[ -](by(?:-(?:sa|nc|nd|nc-sa|nc-nd))?)[ -](\d\.\d)(?:[ -]([a-z]{2}))?$/i.exec(s);
  if (!m) return null;
  const [, terms = '', version = '', port] = m;
  return `https://creativecommons.org/licenses/${terms.toLowerCase()}/${version}/${port ? `${port.toLowerCase()}/` : ''}`;
}

/** A site's name for a link: "Wikipedia" for its articles, otherwise the host name. */
export function siteName(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (/(^|\.)wikipedia\.org$/.test(host)) return 'Wikipedia';
    if (/(^|\.)wikimedia\.org$/.test(host)) return 'Wikimedia Commons';
    return host;
  } catch {
    return 'the source';
  }
}

const SOURCE_NAMES: Record<string, string> = { wikidata: 'Wikidata', osm: 'OpenStreetMap', ourairports: 'OurAirports' };

/** The record in an open-data source, as a label and a link ("Wikidata Q977422"), when the source is a known one. */
export function sourceRecord(source: string | null, ref: string | null): { label: string; url: string } | null {
  if (!source || !ref) return null;
  const name = SOURCE_NAMES[source];
  if (source === 'wikidata' && /^Q\d+$/.test(ref)) return { label: `${name} ${ref}`, url: `https://www.wikidata.org/wiki/${ref}` };
  if (source === 'osm' && /^(node|way|relation)\/\d+$/.test(ref)) return { label: `${name} ${ref}`, url: `https://www.openstreetmap.org/${ref}` };
  if (source === 'ourairports' && /^[A-Z0-9-]{2,10}$/.test(ref)) return { label: `${name} ${ref}`, url: `https://ourairports.com/airports/${ref}/` };
  return null;
}
