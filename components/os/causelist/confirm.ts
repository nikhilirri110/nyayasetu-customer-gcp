// Cause-list confirmation (spec section 4): the items Nyaya Setu matched to the
// advocate by a fuzzy name match, waiting for "Is this you?".
import type { IdentityUser, SuggestedItem } from '@/components/os/round2-types';

export interface Suggestion { item: SuggestedItem; printed: string; score: number }

const key = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase();

/**
 * Items suggested for this user and not answered yet. A printed name the
 * advocate already confirmed or rejected is never asked again. Highest score
 * first, then by date and court order.
 */
export function pendingSuggestions(items: SuggestedItem[], user: Pick<IdentityUser, 'id' | 'causelist_confirmed' | 'causelist_rejected'> | null): Suggestion[] {
  if (!user) return [];
  const answered = new Set([...(user.causelist_confirmed || []), ...(user.causelist_rejected || [])].map(key));
  const out: Suggestion[] = [];
  for (const item of items) {
    if (item.confirm_state?.[user.id]) continue;
    if ((item.users || []).includes(user.id)) continue;
    const s = (item.suggest || []).filter((x) => x.user === user.id).sort((a, b) => b.score - a.score)[0];
    if (!s || answered.has(key(s.printed))) continue;
    out.push({ item, printed: s.printed, score: s.score });
  }
  return out.sort((a, b) => b.score - a.score || String(a.item.date).localeCompare(String(b.item.date)) || a.item.court_code.localeCompare(b.item.court_code));
}

/** "Ravi Kumar v. State of Telangana". */
export const partiesLine = (i: Pick<SuggestedItem, 'petitioner' | 'respondent'>) => [i.petitioner, i.respondent].filter(Boolean).join(' v. ');

/** "3 cause-list entries may be yours". */
export const suggestionsTitle = (n: number) => (n === 1 ? '1 cause-list entry may be yours' : `${n} cause-list entries may be yours`);

/** How sure Nyaya Setu is, in words (the score stays a suggestion either way). */
export const scoreLabel = (score: number) => (score >= 0.9 ? 'Close match' : score >= 0.75 ? 'Likely match' : 'Possible match');

/** The matter a confirmed item belongs to: its own, or a matter with the same case number. */
export function matterForItem<M extends { id: string; case_numbers?: string[] | null }>(item: Pick<SuggestedItem, 'matter' | 'case_number'>, matters: M[]): M | null {
  if (item.matter) return matters.find((m) => m.id === item.matter) || null;
  const n = String(item.case_number || '').toUpperCase();
  return (n && matters.find((m) => (m.case_numbers || []).some((c) => c.toUpperCase() === n))) || null;
}

/** /matters/new prefilled with what the list printed, for "This is my case". */
export function newMatterHref(prefill: { case_number?: string; court_code?: string; petitioner?: string; respondent?: string; item?: string }): string {
  const q = new URLSearchParams();
  if (prefill.case_number) q.set('case_numbers', prefill.case_number);
  if (prefill.court_code) q.set('court', prefill.court_code);
  const name = [prefill.petitioner, prefill.respondent].filter(Boolean).join(' v. ');
  if (name) q.set('name', name.slice(0, 160));
  if (prefill.item) q.set('causelist_item', prefill.item);
  return `/matters/new?${q.toString()}`;
}

/** What /matters/new reads back from newMatterHref (the advocate still checks and opens the matter). */
export function causelistPrefill(search: string): { name?: string; courtCode?: 'TSHC' | 'APHC' | 'other'; caseNumbers?: string } {
  const q = new URLSearchParams(search);
  const out: { name?: string; courtCode?: 'TSHC' | 'APHC' | 'other'; caseNumbers?: string } = {};
  const cn = (q.get('case_numbers') || '').trim();
  if (!cn) return out;
  out.caseNumbers = cn.slice(0, 200);
  const court = q.get('court');
  if (court === 'TSHC' || court === 'APHC' || court === 'other') out.courtCode = court;
  const name = (q.get('name') || '').trim();
  if (name) out.name = name.slice(0, 160);
  return out;
}
