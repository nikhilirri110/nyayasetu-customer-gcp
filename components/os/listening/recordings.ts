// The Recordings list: which conversations, and what each row says. Pure.
import type { ConversationExtraction } from '@/lib/os/types-pilot';
import { firstLine } from './restore';
import { shownName } from './speaker-palette';
import type { ListeningConversation } from './types';

export const RECORDINGS_TITLE = 'Recordings';
export const TRASH_TITLE = 'Recently discarded';
export const READY_TO_FILE_TEXT = 'Recording ready to file';

const me = (userId: string) => String(userId).replace(/[^a-zA-Z0-9_]/g, '');

/** Every conversation I started that is not discarded (contract item 12). */
export const recordingsFilter = (userId: string) => `started_by = "${me(userId)}" && status != "discarded"`;

/** Mine, ready to file: Today's "Needs you" and the count next to Recordings. */
export const readyFilter = (userId: string) => `started_by = "${me(userId)}" && status = "ready"`;

/** The status chip: "Listening", "Nyaya Setu is working", "Ready to file", "Filed to <matter>", "Failed". */
export function statusChip(status: string, matterName?: string | null): { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' } {
  switch (status) {
    case 'recording': return { label: 'Listening', tone: 'blocked' };
    case 'processing': return { label: 'Nyaya Setu is working', tone: 'run' };
    case 'ready': return { label: 'Ready to file', tone: 'judgment' };
    case 'filed': return { label: matterName ? `Filed to ${matterName}` : 'Filed', tone: 'ok' };
    case 'failed': return { label: 'Failed', tone: 'blocked' };
    default: return { label: 'Discarded', tone: 'muted' };
  }
}

/** The client's name if Nyaya Setu found one (or a client speaker is named), else the first thing said. */
export function rowTitle(c: Pick<ListeningConversation, 'extraction' | 'speakers' | 'segments'>): string {
  const ex = (c.extraction || null) as ConversationExtraction | null;
  const fromFields = ex?.fields?.find((f) => f.field === 'client_name' && String(f.value || '').trim())?.value;
  const client = String(ex?.client_name || fromFields || '').trim();
  if (client) return client;
  const named = (c.speakers || []).find((s) => s.role === 'client' && shownName(s));
  if (named) return shownName(named);
  return firstLine(c.segments);
}
