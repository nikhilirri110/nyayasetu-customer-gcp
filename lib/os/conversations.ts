// (server-only) Nyaya Setu's memory of its conversations with each lawyer, by phone
// and in the voice panel. The voice gateway reports a call when it ends
// (saveConversation); the next call starts with memoryBrief, so Nyaya Setu knows what
// was asked last time, what it answered and what is still open, plus the
// firm's standing memories. Stored in the `conversations` collection.
import { adminPb } from '@/lib/os/server';
import type { UserRecord } from '@/lib/os/types';

export type Turn = { role: 'user' | 'model'; text: string };
/** One question put to Nyaya Setu on a call: pending until answered, delivered once said to the lawyer. */
export type Ask = { question: string; matter?: string; status: 'pending' | 'answered' | 'delivered' | 'failed'; answer?: string; at?: string };

const MAX_TURNS = 60;
const clip = (s: unknown, n: number) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

export function cleanTurns(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t: any) => t && (t.role === 'user' || t.role === 'model') && String(t.text || '').trim())
    .slice(-MAX_TURNS)
    .map((t: any) => ({ role: t.role, text: clip(t.text, 1500) }));
}

export function cleanAsks(raw: unknown): Ask[] {
  if (!Array.isArray(raw)) return [];
  const states = new Set(['pending', 'answered', 'delivered', 'failed']);
  return raw
    .filter((a: any) => a && String(a.question || '').trim())
    .slice(-20)
    .map((a: any) => ({
      question: clip(a.question, 600), matter: a.matter ? clip(a.matter, 120) : undefined,
      status: states.has(a.status) ? a.status : 'pending', answer: a.answer ? clip(a.answer, 4000) : undefined, at: a.at ? clip(a.at, 40) : undefined,
    }));
}

/** Record one call or voice session. Upserts by ref (the call id) so a late answer can be added. */
export async function saveConversation(user: Pick<UserRecord, 'id' | 'firm'>, c: { channel: 'phone' | 'voice'; ref: string; turns?: unknown; asks?: unknown }) {
  const turns = cleanTurns(c.turns);
  const asks = cleanAsks(c.asks);
  if (!turns.length && !asks.length) return null;
  const pb = await adminPb();
  const existing = c.ref ? await pb.collection('conversations').getFirstListItem<any>(pb.filter('ref = {:r} && user = {:u}', { r: c.ref, u: user.id })).catch(() => null) : null;
  const data = { firm: user.firm, user: user.id, channel: c.channel, ref: c.ref, turns, asks, ended: new Date().toISOString() };
  return existing ? pb.collection('conversations').update(existing.id, { ...data, turns: turns.length ? turns : existing.turns }) : pb.collection('conversations').create(data);
}

/** Add or update one question's answer on a finished call (the answer came after hang-up). */
export async function recordLateAnswer(user: Pick<UserRecord, 'id' | 'firm'>, ref: string, ask: Ask) {
  const pb = await adminPb();
  const existing = await pb.collection('conversations').getFirstListItem<any>(pb.filter('ref = {:r} && user = {:u}', { r: ref, u: user.id })).catch(() => null);
  const asks = cleanAsks([...(existing?.asks || []).filter((a: Ask) => a.question !== ask.question), ask]);
  if (existing) return pb.collection('conversations').update(existing.id, { asks });
  return pb.collection('conversations').create({ firm: user.firm, user: user.id, channel: 'phone', ref, turns: [], asks, ended: new Date().toISOString() });
}

const ago = (iso: string, now: number) => {
  const mins = Math.max(1, Math.round((now - Date.parse(iso.replace(' ', 'T'))) / 60_000));
  return mins < 90 ? `${mins} minutes ago` : mins < 36 * 60 ? `${Math.round(mins / 60)} hours ago` : `${Math.round(mins / 1440)} days ago`;
};

/**
 * What Nyaya Setu remembers going into a new call: the firm's standing memories and
 * the lawyer's last few conversations (questions, answers, what is still open,
 * the last things said). Plain text, at most `max` characters, newest last.
 */
export async function memoryBrief(user: Pick<UserRecord, 'id' | 'firm'>, max = 4000, now = Date.now()): Promise<string> {
  const pb = await adminPb();
  const since = new Date(now - 14 * 86_400_000).toISOString().replace('T', ' ');
  const [firmMem, convs] = await Promise.all([
    pb.collection('memories').getList<any>(1, 12, { filter: pb.filter('firm = {:f} && scope = "firm" && status = "active" && kind != "knowledge_card"', { f: user.firm }), sort: '-created', fields: 'text' }).catch(() => ({ items: [] as any[] })),
    pb.collection('conversations').getList<any>(1, 3, { filter: pb.filter('user = {:u} && created >= {:s}', { u: user.id, s: since }), sort: '-created' }).catch(() => ({ items: [] as any[] })),
  ]);
  return renderMemory(firmMem.items.map((m: any) => m.text), convs.items.reverse(), max, now);
}

export function renderMemory(firm: string[], convs: { channel: string; created: string; turns?: Turn[]; asks?: Ask[] }[], max = 4000, now = Date.now()): string {
  const parts: string[] = [];
  if (firm.length) parts.push(`Firm standards:\n${firm.map((t) => `- ${clip(t, 220)}`).join('\n')}`);
  for (const c of convs) {
    const lines = [`${c.channel === 'phone' ? 'Phone call' : 'Voice panel'}, ${ago(c.created, now)}:`];
    for (const a of c.asks || []) {
      lines.push(`- Asked Nyaya Setu: "${clip(a.question, 240)}"${a.matter ? ` (${clip(a.matter, 60)})` : ''}: ${a.status === 'pending' ? 'NOT ANSWERED YET (follow up on it)' : a.status === 'failed' ? 'Nyaya Setu could not answer then (offer to try again)' : `${a.status === 'answered' ? 'answered but NOT TOLD to the lawyer yet. ' : ''}Nyaya Setu said: ${clip(a.answer, 700)}`}`);
    }
    const tail = (c.turns || []).slice(-10).map((t) => `  ${t.role === 'user' ? 'Lawyer' : 'Nyaya Setu'}: ${clip(t.text, 220)}`);
    if (tail.length) lines.push('  Last words:', ...tail);
    parts.push(lines.join('\n'));
  }
  // Newest conversations matter most: drop from the front until it fits.
  let out = parts.join('\n\n');
  while (out.length > max && parts.length > 1) { parts.splice(firm.length ? 1 : 0, 1); out = parts.join('\n\n'); }
  return out.slice(-max);
}
