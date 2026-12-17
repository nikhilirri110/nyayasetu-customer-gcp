// (server-only) match_matter for the voice panel and the phone line: before
// opening a new matter, Nyaya Setu checks whether the lawyer is describing one they
// already have (engine/src/conversation.ts bestMatch: score 0..1, shown at
// 0.80 or more). Matters voice may not discuss are never named.
import { quick } from './engine';
import { voiceBlockedMatters } from './voice-server';
import type { FirmRecord, UserRecord } from './types';

type Found = { matter: string; score: number; reasons: string[]; name?: string; number?: string };

/** The spoken answer to match_matter. */
export function matchMessage(r: { match: Found | null; candidates: Found[] }, blocked: Set<string>, opened: 'navigate' | 'phone'): string {
  const label = (m: Found) => `${m.name || 'a matter'}${m.number ? ` (${m.number})` : ''}`;
  const why = (m: Found) => m.reasons.slice(0, 3).join('; ');
  if (r.match && blocked.has(r.match.matter)) return 'It may be an existing matter that Nyaya Setu voice cannot discuss (its client does not permit it). Ask the lawyer to check on screen before opening a new one.';
  if (r.match) {
    const next = opened === 'navigate'
      ? `On a yes, call navigate with page "matter" and matter "${r.match.matter}" instead of opening a new matter; on a no, open a new matter.`
      : 'On a yes, do not open a new matter: work on that one. On a no, open a new matter.';
    return `This sounds like ${label(r.match)} (match ${Math.round(r.match.score * 100)} percent: ${why(r.match)}). Ask the lawyer in one sentence: "This sounds like ${r.match.name || 'that matter'}. Is it the same matter?" ${next}`;
  }
  const close = r.candidates.filter((c) => !blocked.has(c.matter) && c.score >= 0.6);
  if (close.length >= 2) return `More than one existing matter could fit: ${close.slice(0, 3).map((c) => label(c)).join('; ')}. Ask the lawyer whether it is one of these or a new matter.`;
  if (close.length === 1) return `No clear match. The closest is ${label(close[0])} (${why(close[0])}), but it is not a strong match. If the lawyer did not say it is that matter, treat it as new.`;
  return 'No existing matter matches. Treat it as a new matter.';
}

/** Run the match as the lawyer, minus matters voice may not discuss. */
export async function matchForVoice(user: UserRecord, firm: FirmRecord, args: Record<string, unknown>, opened: 'navigate' | 'phone'): Promise<string> {
  const pick = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).slice(0, 500) : Array.isArray(args[k]) ? (args[k] as unknown[]).map(String).join('; ').slice(0, 500) : '');
  const court = pick('court');
  const r = await quick<{ match: Found | null; candidates: Found[] }>('match', user, {
    client_name: pick('client_name'), counterparty: pick('counterparty'), parties: pick('parties'), case_numbers: pick('case_numbers'),
    court_code: /telangana|tshc/i.test(court) ? 'TSHC' : /andhra|aphc/i.test(court) ? 'APHC' : court ? 'other' : '', case_type: pick('case_type'), subject: pick('subject'),
  });
  return matchMessage(r, await voiceBlockedMatters(user, firm), opened);
}
