/**
 * Header breadcrumb wiring for /dashboard/[caseId]/<section>/<itemId>.
 *
 * The parent crumb ("Documents", "Files", …) has to link at a route that
 * actually renders. Documents live under /docs/[docId] but are *listed* inside
 * Files — there is no /docs index page — so the Documents crumb has to send you
 * back to the vault. Linking it at `${base}/docs` 404'd.
 */

export const SECTION_LABELS: Record<string, string> = {
  assistant: "Assistant",
  vault: "Files",
  review: "Tabular Reviews",
  intake: "Intake",
  editor: "Documents", // legacy /editor routes redirect into /docs
  docs: "Documents",
  // NB: only sections that render something belong here. /calendar and
  // /call-assistant are empty route stubs with no page, so labelling them would
  // put a crumb on screen that links nowhere.
}

/**
 * Section → the route segment that owns its list page. Sections absent from
 * this map list themselves; sections whose detail pages live under a segment
 * with no index page redirect to the section that does list them.
 */
const SECTION_LIST_SEGMENT: Record<string, string> = {
  docs: "vault",
  editor: "vault",
}

export function sectionLabelFor(section: string | undefined): string | undefined {
  return section ? SECTION_LABELS[section] : undefined
}

/**
 * Href for the section crumb, or null when the section has no list page to
 * return to (so the caller renders plain text instead of a dead link).
 */
export function sectionListHref(base: string, section: string | undefined): string | null {
  if (!section || !SECTION_LABELS[section]) return null
  return `${base}/${SECTION_LIST_SEGMENT[section] ?? section}`
}
