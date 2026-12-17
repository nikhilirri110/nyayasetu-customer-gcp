import { describe, it, expect } from 'vitest';
import { SECTION_LABELS, sectionLabelFor, sectionListHref } from '@/lib/breadcrumbs';

/**
 * Opening a document from Files lands on /dashboard/<case>/docs/<docId>. The
 * header breadcrumb linked its parent crumb at /dashboard/<case>/docs — a route
 * segment with no page, so going "back" through the breadcrumb 404'd.
 * Documents are listed inside Files, so that crumb must point at the vault.
 */
describe('sectionListHref', () => {
  const base = '/dashboard/abc123';

  it('sends the Documents crumb back to Files, not to the pageless /docs route', () => {
    expect(sectionListHref(base, 'docs')).toBe('/dashboard/abc123/vault');
  });

  it('sends the legacy /editor crumb back to Files too', () => {
    expect(sectionListHref(base, 'editor')).toBe('/dashboard/abc123/vault');
  });

  it('keeps sections that own a list page pointing at themselves', () => {
    expect(sectionListHref(base, 'vault')).toBe('/dashboard/abc123/vault');
    expect(sectionListHref(base, 'review')).toBe('/dashboard/abc123/review');
    expect(sectionListHref(base, 'intake')).toBe('/dashboard/abc123/intake');
    expect(sectionListHref(base, 'assistant')).toBe('/dashboard/abc123/assistant');
  });

  it('returns null for sections with no list page so no dead link is rendered', () => {
    expect(sectionListHref(base, 'not-a-section')).toBeNull();
    expect(sectionListHref(base, undefined)).toBeNull();
  });

  it('labels every section it can link', () => {
    for (const section of Object.keys(SECTION_LABELS)) {
      expect(sectionLabelFor(section)).toBeTruthy();
      expect(sectionListHref(base, section)).not.toBeNull();
    }
  });
});
