/**
 * Map a citation URL to a clean, human-readable source label.
 *
 * The "Used N sources" list and the inline citation chips used to show the raw
 * hostname (e.g. "courtlistener.com") or — worse — the full long URL. Lawyers
 * recognize sources by name, not domain. This maps the known legal-research
 * domains to their product names and falls back to the bare hostname (stripped
 * of "www.") for anything else (e.g. a WebFetch page → "ny.gov").
 *
 * Used by: the inline citation chip, the bottom "Used N sources" summary, and
 * the sub-agent source chips — so the whole UI shows one consistent label per
 * source.
 */

/** Known legal-research domains → product name. Matched on the hostname. */
const KNOWN_SOURCES: Array<{ test: (host: string) => boolean; label: string }> = [
  { test: (h) => h === 'courtlistener.com' || h.endsWith('.courtlistener.com'), label: 'CourtListener' },
  { test: (h) => h === 'indiankanoon.org' || h.endsWith('.indiankanoon.org'), label: 'Indian Kanoon' },
  { test: (h) => h === 'indiacode.nic.in' || h.endsWith('.indiacode.nic.in'), label: 'India Code' },
];

/**
 * A short, clean label for a source URL — the product name for known legal
 * sources, otherwise the hostname without "www.". Returns the raw input on a
 * malformed URL so a bad marker never throws.
 */
export function sourceLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const known = KNOWN_SOURCES.find((s) => s.test(host));
    return known ? known.label : host;
  } catch {
    return url;
  }
}

/**
 * A slightly longer "title — source" form, for hover cards / accessibility,
 * where the raw URL alone is unhelpful. For known sources this is just the
 * label (the case name isn't recoverable from a URL alone here); for arbitrary
 * web pages it's the hostname. Kept distinct from {@link sourceLabel} so the
 * chip badge stays short while the hover detail can be fuller later.
 */
export function sourceTitle(url: string): string {
  return sourceLabel(url);
}