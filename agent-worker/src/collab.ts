/**
 * Hocuspocus collaboration server (unified-docs spec §3), mounted on the
 * worker's HTTP server as a websocket upgrade on /collab (see server.ts).
 *
 * - Auth: the client passes its PocketBase user token as the Hocuspocus
 *   token. We validate it (authRefresh), then resolve the user's role on the
 *   doc's case: owner/admin edit, view/approver connect read-only, no case
 *   access = rejected.
 * - Persistence: `editor_docs.ydoc` (base64 Yjs update) is the source of
 *   truth once collab has touched a doc; every debounced store also derives
 *   tiptap JSON + snippet into the legacy fields so search/export/AI keep
 *   working, and writes a daily "Auto snapshot" doc_versions row.
 * - Presence: awareness updates are summarized (throttled) into
 *   `editor_docs.activeUsers` so Files rows can show who's in a doc.
 *
 * Requires the admin client (POCKETBASE_ADMIN_*): editor_docs rows are
 * owner-scoped, but collaborators legitimately edit them through here.
 */
import { Hocuspocus } from '@hocuspocus/server';
import { TiptapTransformer } from '@hocuspocus/transformer';
import * as Y from 'yjs';
import { generateText, type JSONContent } from '@tiptap/core';
import type PocketBase from 'pocketbase';
import { getCollabExtensions } from './collab-extensions.js';
import { getAdmin, pbForUser } from './pocketbase.js';

const extensions = getCollabExtensions();

const STORE_DEBOUNCE_MS = Number(process.env.COLLAB_STORE_DEBOUNCE_MS ?? 2000);
const PRESENCE_THROTTLE_MS = Number(process.env.COLLAB_PRESENCE_THROTTLE_MS ?? 15_000);

interface CollabContext {
  userId: string;
  readOnly: boolean;
}

function deriveSnippet(plainText: string): string {
  const trimmed = plainText.trim().replace(/\s+/g, ' ');
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}…` : trimmed;
}

function hasBlockContent(json: unknown): json is JSONContent {
  return (
    !!json &&
    typeof json === 'object' &&
    Array.isArray((json as JSONContent).content) &&
    ((json as JSONContent).content as unknown[]).length > 0
  );
}

async function readPb(): Promise<PocketBase | null> {
  return getAdmin();
}

/** Resolve the user's effective role for a doc; throws to reject the connection.
 *  Exported for tests. */
export async function authorize(token: string, docId: string): Promise<CollabContext> {
  if (!token) throw new Error('missing token');
  const userPb = pbForUser(token);
  const auth = await userPb.collection('users').authRefresh();
  const userId = auth.record.id as string;

  const admin = await readPb();
  const docPb = admin ?? userPb;
  const doc = await docPb.collection('editor_docs').getOne(docId);

  let readOnly: boolean;
  if (doc.userId === userId) {
    readOnly = false;
  } else {
    // Reading the case with the USER's client doubles as the access check —
    // PocketBase rules reject users with no access to the case at all.
    const caseRec = await userPb.collection('cases').getOne(doc.caseId as string);
    const access = (caseRec.access ?? {}) as Record<string, string>;
    const role = caseRec.lawyerId === userId ? 'owner' : (access[userId] ?? 'view');
    readOnly = role !== 'owner' && role !== 'admin';
  }
  return { userId, readOnly };
}

/** Once-per-day automatic version snapshot (doc_versions) on store. */
async function maybeDailySnapshot(admin: PocketBase, docId: string, caseId: string, ownerId: string, content: JSONContent) {
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  try {
    await admin
      .collection('doc_versions')
      .getFirstListItem(`docId = "${docId}" && label = "Auto snapshot" && created >= "${dayStart.toISOString().replace('T', ' ')}"`);
    return; // today's snapshot exists
  } catch {
    // none today (or collection missing — surfaced by the create below)
  }
  try {
    await admin.collection('doc_versions').create({
      docId,
      caseId,
      content,
      label: 'Auto snapshot',
      createdBy: ownerId,
    });
  } catch (err) {
    console.warn(`[collab] daily snapshot failed for ${docId}:`, (err as Error).message);
  }
}

export function createCollabServer(): Hocuspocus {
  // Throttle presence writes per doc.
  const lastPresenceWrite = new Map<string, number>();

  return new Hocuspocus({
    debounce: STORE_DEBOUNCE_MS,
    // Cloud Run gives a single instance consistent memory; multi-instance
    // deployments must route /collab to one instance (or add a Redis
    // extension) — documented in the README.
    quiet: true,

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const context = await authorize(String(token ?? ''), documentName);
      if (context.readOnly) connectionConfig.readOnly = true;
      return context;
    },

    async onLoadDocument({ document, documentName }) {
      const admin = await readPb();
      if (!admin) return document;
      const rec = await admin.collection('editor_docs').getOne(documentName);
      const ydoc = rec.ydoc as string | undefined;
      if (ydoc) {
        Y.applyUpdate(document, new Uint8Array(Buffer.from(ydoc, 'base64')));
        return document;
      }
      if (hasBlockContent(rec.content)) {
        // First collaborative open of a legacy doc: seed from tiptap JSON.
        return TiptapTransformer.toYdoc(rec.content, 'default', extensions);
      }
      return document;
    },

    async onStoreDocument({ document, documentName }) {
      // NEVER throw out of this hook: Hocuspocus re-throws store errors and its
      // debouncer invokes this from a bare setTimeout — an escaped rejection is
      // process-fatal (takes every in-flight run and collab session with it).
      // A failed persist (doc deleted mid-session, transient PB outage) is
      // retried on the next store tick anyway.
      try {
        const admin = await readPb();
        if (!admin) {
          console.error('[collab] no admin client configured — collab edits are NOT being persisted', documentName);
          return;
        }
        const json = TiptapTransformer.fromYdoc(document, 'default') as JSONContent;
        const update = Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64');
        let snippet = '';
        try {
          snippet = deriveSnippet(generateText(json, extensions));
        } catch {
          // schema hiccup — persist content anyway
        }
        const rec = await admin.collection('editor_docs').update(documentName, {
          ydoc: update,
          content: json,
          snippet,
        });
        await maybeDailySnapshot(admin, documentName, rec.caseId as string, rec.userId as string, json);
      } catch (err) {
        console.error(`[collab] persist failed for ${documentName}:`, (err as Error).message);
      }
    },

    async onAwarenessUpdate({ documentName, states }) {
      const now = Date.now();
      const last = lastPresenceWrite.get(documentName) ?? 0;
      if (now - last < PRESENCE_THROTTLE_MS) return;
      lastPresenceWrite.set(documentName, now);
      const admin = await readPb();
      if (!admin) return;
      const users = states
        .map((s) => (s as { user?: { id?: string; name?: string; color?: string } }).user)
        .filter((u): u is { id?: string; name?: string; color?: string } => !!u)
        .slice(0, 20);
      // Dedupe by user id (multiple tabs = one person).
      const seen = new Set<string>();
      const deduped = users.filter((u) => {
        const key = u.id ?? u.name ?? '';
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      try {
        await admin.collection('editor_docs').update(documentName, { activeUsers: deduped });
      } catch (err) {
        console.warn(`[collab] presence write failed for ${documentName}:`, (err as Error).message);
      }
    },

    async onDisconnect({ documentName, clientsCount }) {
      if (clientsCount > 0) return;
      lastPresenceWrite.delete(documentName);
      const admin = await readPb();
      if (!admin) return;
      try {
        await admin.collection('editor_docs').update(documentName, { activeUsers: [] });
      } catch {
        // best-effort
      }
    },
  });
}
