// Memory: firm standards and matter preferences Nyaya Setu keeps in mind.
// loadMatter() attaches both to the matter, and dealBrief() renders them, so
// every capability (chat, planning, drafting, review) follows them without
// call-site changes. Nyaya Setu learns matter memory from the conversation; firm
// memory is set by curators, Nyaya Setu may only suggest it.
import { db } from './pb.js';

export interface MemoryItem { id: string; scope: 'firm' | 'matter'; text: string; kind: string; status: string }
export interface MatterMemory { firm: MemoryItem[]; matter: MemoryItem[] }

const MAX_ITEMS = 40;

export async function loadMemory(firmId: string, matterId: string): Promise<MatterMemory> {
  try {
    const pb = await db();
    const rows = await pb.collection('memories').getFullList<MemoryItem & { matter: string }>({
      // Knowledge cards are lessons to look up, not standing instructions: never in every prompt.
      filter: pb.filter('firm = {:f} && status = "active" && kind != "knowledge_card" && (scope = "firm" || matter = {:m})', { f: firmId, m: matterId }),
      sort: 'created',
    });
    return {
      firm: rows.filter((r) => r.scope === 'firm').slice(-MAX_ITEMS),
      matter: rows.filter((r) => r.scope === 'matter').slice(-MAX_ITEMS),
    };
  } catch {
    return { firm: [], matter: [] }; // collection not migrated yet: no memory
  }
}

export function memoryBrief(mem?: MatterMemory | null): string {
  if (!mem || (!mem.firm.length && !mem.matter.length)) return '';
  return [
    mem.firm.length && `FIRM STANDARDS (set by the firm; follow them unless the lawyer says otherwise for this matter):\n${mem.firm.map((m) => `- ${m.text}`).join('\n')}`,
    mem.matter.length && `MATTER MEMORY (what the team has told you about this matter; it overrides firm standards where they conflict):\n${mem.matter.map((m) => `- ${m.text}`).join('\n')}`,
  ].filter(Boolean).join('\n');
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);

/** Near-duplicate check: most of the words already recorded in one memory. */
export function isDuplicate(text: string, existing: { text: string }[]): boolean {
  const a = new Set(norm(text));
  if (!a.size) return true;
  return existing.some((e) => {
    const b = new Set(norm(e.text));
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    return shared / Math.min(a.size, b.size || 1) >= 0.8;
  });
}

export interface LearnedMemory { scope: 'matter' | 'firm'; kind: 'preference' | 'standard' | 'fact'; text: string }

/**
 * Save what Nyaya Setu learned from one lawyer message. Matter memory is active at
 * once (the team can edit or delete it); firm memory waits for a curator.
 */
export async function remember(opts: { firm: string; matter: string; user: string; message: string; items: LearnedMemory[] }) {
  const pb = await db();
  const existing = await pb.collection('memories').getFullList<MemoryItem>({
    filter: pb.filter('firm = {:f} && (scope = "firm" || matter = {:m})', { f: opts.firm, m: opts.matter }),
    fields: 'id,scope,text,kind,status',
  });
  const saved: (MemoryItem & { scope: 'firm' | 'matter' })[] = [];
  for (const it of opts.items.slice(0, 3)) {
    const text = it.text.trim().replace(/\s+/g, ' ').slice(0, 600);
    if (text.length < 8 || isDuplicate(text, [...existing, ...saved])) continue;
    const rec = await pb.collection('memories').create<MemoryItem>({
      firm: opts.firm, scope: it.scope, matter: opts.matter, text, kind: it.kind,
      origin: 'lisa', status: it.scope === 'firm' ? 'suggested' : 'active', source_message: opts.message, created_by: opts.user || '',
    });
    saved.push({ ...rec, scope: it.scope });
  }
  return saved;
}
