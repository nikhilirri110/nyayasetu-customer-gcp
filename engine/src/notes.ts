// The advocate's own notes as matter context for Nyaya Setu (round 2 spec 7):
// loadMatter() attaches them and dealBrief() renders them, so chat, planning
// and drafting read them without call-site changes, labelled as the
// advocate's notes (their thinking and what they saw in court, not court
// documents or evidence). Rich notes (matter_notes, not deleted) and the
// older hearing notes that no rich note stands for; newest first, within a
// budget so a long notebook never crowds out the record.
import { db } from './pb.js';

export interface AdvocateNote { kind: 'note' | 'hearing' | 'idea'; date: string; title: string; text: string; pinned?: boolean }

const PER_NOTE = 1500;
const BUDGET = 8000;
const MAX_NOTES = 30;

/** Markdown to plain text: attachments by name, links by their words. */
export function noteText(md: string): string {
  return String(md || '')
    .replace(/!?\[([^\]]*)\]\(attachment:([^)\s]*)[^)]*\)/g, (_m, alt, file) => `[attachment: ${alt || decodeURIComponentSafe(file)}]`)
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1 ($2)')
    .replace(/^\s*[-*]\s+\[x\]\s*/gim, '(done) ')
    .replace(/^\s*[-*]\s+\[ \]\s*/gim, '(to do) ')
    .replace(/[*_`~]|^#+\s*|^>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function decodeURIComponentSafe(s: string) { try { return decodeURIComponent(s); } catch { return s; } }

export async function loadAdvocateNotes(matterId: string): Promise<AdvocateNote[]> {
  try {
    const pb = await db();
    const by = pb.filter('matter = {:m}', { m: matterId });
    const [notes, hearing] = await Promise.all([
      pb.collection('matter_notes').getFullList<any>({ filter: `${by} && deleted_at = ""`, sort: '-created', fields: 'id,kind,title,body,pinned,held_on,created,hearing_note', batch: 200 }),
      pb.collection('hearing_notes').getFullList<any>({ filter: by, sort: '-created', fields: 'id,held_on,created,text', batch: 200 }).catch(() => []),
    ]);
    const linked = new Set(notes.map((n) => n.hearing_note).filter(Boolean));
    const all: AdvocateNote[] = [
      ...notes.map((n) => ({ kind: (n.kind || 'note') as AdvocateNote['kind'], date: String(n.held_on || n.created || '').slice(0, 10), title: String(n.title || ''), text: noteText(n.body), pinned: !!n.pinned })),
      ...hearing.filter((h) => !linked.has(h.id)).map((h) => ({ kind: 'hearing' as const, date: String(h.held_on || h.created || '').slice(0, 10), title: 'Hearing notes', text: String(h.text || '').trim() })),
    ].filter((n) => n.text || n.title);
    // Pinned first, then newest.
    all.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.date.localeCompare(a.date));
    return all.slice(0, MAX_NOTES);
  } catch {
    return []; // collection not migrated yet: no notes
  }
}

const KIND: Record<AdvocateNote['kind'], string> = { note: 'Note', hearing: 'Hearing note', idea: 'Research idea' };

export function notesBrief(notes?: AdvocateNote[] | null): string {
  if (!notes || !notes.length) return '';
  const lines: string[] = [];
  let used = 0;
  for (const n of notes) {
    const text = n.text.length > PER_NOTE ? `${n.text.slice(0, PER_NOTE)} [...]` : n.text;
    const line = `- [${KIND[n.kind] || 'Note'}${n.date ? `, ${n.date}` : ''}${n.pinned ? ', pinned' : ''}] ${n.title && !text.startsWith(n.title) ? `${n.title}: ` : ''}${text.replace(/\n+/g, ' / ')}`;
    if (used + line.length > BUDGET) { lines.push(`- (${notes.length - lines.length} older note${notes.length - lines.length === 1 ? '' : 's'} not shown)`); break; }
    lines.push(line);
    used += line.length;
  }
  return `ADVOCATE'S NOTES (written by the advocates on this matter: their own notes, research ideas and what they saw in court. They are the team's notes, not court documents or evidence; use them as the team's knowledge and say when a point comes from them):\n${lines.join('\n')}`;
}
