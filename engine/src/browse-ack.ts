// The acknowledgement gate in Nyaya Setu's browser (spec section 9). Before any
// click or key the policy classes as submit, upload, pay, sign or agree
// (browse-policy.ts), Nyaya Setu:
//   1. reads the page and builds the payload: the site, the action, every
//      field it filled with the value it has now, the documents it attached
//      (name, sha256, pages, size) and the fee if one shows;
//   2. takes a screenshot and creates a pending acknowledgement (the payload,
//      its hash, the screenshot) and pushes ack_needed to the advocate;
//   3. stops with ask kind "ack" until the advocate gives it (POST /api/os/acks),
//      cancels it, says no, or 20 minutes pass;
//   4. on "given", reads the page again: if any field, document or the fee
//      changed since, the acknowledgement is void and it must ask again;
//   5. acts, then marks it used (single use) and writes a "portal" journey event.
// No "remember my choice": every action asks again.
//
// Kept apart from browse.ts (which needs the Agent SDK) so it can be tested
// with a fake browser and database.
import { ACK_TEXT, ackPayloadHash, type AckPayload } from './acks.js';
import { ACK_KIND, type AckClass, type El } from './browse-policy.js';

export type AckDoc = AckPayload['documents'][number];
export type AckAnswer = { outcome: 'approved' | 'denied' | 'answered' | 'returned' | 'timeout' | 'stopped'; note?: string };

export interface SnapEl { ref: string; role: string; name: string; type?: string; value?: string; checked?: boolean }
export interface Snap { url: string; title?: string; elements: SnapEl[]; text: string }

/** What a browser run keeps for the gate. */
export interface AckRun {
  task: { id: string; firm: string; user: string; matter?: string };
  /** Fields Nyaya Setu filled on the current page, by ref, in order (the label it saw). */
  filled: Map<string, { label: string }>;
  /** Documents attached since the last acknowledged submit. */
  documents: AckDoc[];
  aborted(): boolean;
  /** An answer posted from the app (approve, deny, stop) since the last call, if any. */
  takeAnswer(): AckAnswer | null;
  setAsk(ask: { kind: 'ack'; message: string; ack: string; ack_kind: string } | null): Promise<void>;
  step(kind: 'action' | 'note' | 'ask' | 'lawyer' | 'result' | 'error', text: string): void;
}

export interface AckIO {
  pb: any;
  act(body: Record<string, unknown>): Promise<any>;
  push?(user: string, ack: string, matter?: string): Promise<unknown>;
  sleep(ms: number): Promise<void>;
  now(): number;
  waitMs: number;
  pollMs: number;
  screenshotBlob?(jpegBase64: string): Blob;
}

const WORDS: Record<AckClass, string> = { submit: 'Submit', upload: 'Upload', pay: 'Pay', sign: 'Sign', agree: 'Agree' };
const FEE_NEAR = /(?:fee|amount|total|payable)[^\n₹]{0,40}?((?:₹|Rs\.?|INR)\s*[\d,]+(?:\.\d{1,2})?)/i;
const MONEY = /(?:₹|Rs\.?|INR)\s*[\d,]+(?:\.\d{1,2})?/i;

const host = (url: string) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };

function valueOf(e: SnapEl): string {
  if (e.type === 'checkbox' || e.type === 'radio' || e.role === 'checkbox' || e.role === 'radio') return e.checked ? 'ticked' : 'not ticked';
  return String(e.value ?? '');
}

/** The fee the page shows, if any: an amount next to "fee", "amount" or "total", or any amount on a payment step. */
export function feeOn(text: string, cls: AckClass): string | null {
  const near = FEE_NEAR.exec(text || '');
  if (near) return near[1].replace(/\s+/g, ' ').trim();
  if (cls === 'pay') { const any = MONEY.exec(text || ''); if (any) return any[0].replace(/\s+/g, ' ').trim(); }
  return null;
}

/**
 * What the advocate acknowledges, read from the page as it is now: the fields
 * Nyaya Setu filled (their current values; password fields never carry one), the
 * documents, the fee. Fields no longer on the page are left out.
 */
export function buildPortalPayload(snap: Snap, run: Pick<AckRun, 'filled' | 'documents'>, req: { cls: AckClass; element: Pick<El, 'name' | 'ref'>; intent: string; documents?: AckDoc[] }): AckPayload {
  const fields: AckPayload['fields'] = [];
  for (const [ref, f] of run.filled) {
    const e = snap.elements.find((x) => x.ref === ref);
    if (!e || e.type === 'password') continue;
    fields.push({ label: (e.name || f.label || ref).slice(0, 300), value: valueOf(e).slice(0, 4000) });
  }
  const docs = [...run.documents, ...(req.documents || [])];
  const seen = new Set<string>();
  return {
    site: host(snap.url) || 'unknown site',
    url: String(snap.url || '').slice(0, 2000),
    action: `${WORDS[req.cls]}: "${String(req.element.name || req.element.ref || 'this').slice(0, 120)}" (${String(req.intent || '').slice(0, 300)})`,
    fields,
    documents: docs.filter((d) => !seen.has(d.sha256) && (seen.add(d.sha256), true)),
    fee: feeOn(snap.text, req.cls),
  };
}

const MATTER_EVENTS_MISSING = /missing collection|not found|wasn't found|no such table/i;

/** One journey event (matter_events, WS1's collection); never throws. MERGE NOTE: collection from 1790003000. */
export async function addMatterEvent(pb: any, ev: Record<string, unknown> & { matter: string; date: string; kind: string; title: string; dedupe?: string }): Promise<string | null> {
  try {
    const row = { detail: '', refs: {}, data: {}, actor: '', dedupe: '', ...ev, title: String(ev.title).slice(0, 200) };
    if (ev.dedupe) {
      const hit = await pb.collection('matter_events').getList(1, 1, { filter: pb.filter('matter = {:m} && dedupe = {:d}', { m: ev.matter, d: ev.dedupe }) });
      if (hit.items[0]) { await pb.collection('matter_events').update(hit.items[0].id, row); return hit.items[0].id; }
    }
    return (await pb.collection('matter_events').create(row)).id;
  } catch (e: any) {
    if (!(e?.status === 404 || MATTER_EVENTS_MISSING.test(String(e?.message || '')))) console.warn('[browse] journey event not written:', String(e?.message || e).slice(0, 160));
    return null;
  }
}

export type GateResult =
  | { ok: true; ack: string; payload: AckPayload; hash: string }
  | { ok: false; reason: 'denied' | 'timeout' | 'stopped' | 'changed'; message: string; ack?: string };

async function voidAck(pb: any, id: string, why: string) {
  await pb.collection('acknowledgements').update(id, { status: 'void', void_reason: why.slice(0, 300) }).catch(() => {});
}

async function snapshot(io: AckIO): Promise<Snap> {
  let s = await io.act({ action: 'snapshot' });
  if (s?.handedBack) s = await io.act({ action: 'snapshot' });
  return s as Snap;
}

/**
 * Stop for the advocate's acknowledgement. Resolves ok only with a given
 * acknowledgement whose payload still matches the page. The caller acts, then
 * calls ackUsed.
 */
export async function ackGate(run: AckRun, io: AckIO, req: { cls: AckClass; element: Pick<El, 'name' | 'ref'>; intent: string; documents?: AckDoc[] }): Promise<GateResult> {
  const t = run.task;
  const kind = ACK_KIND[req.cls];
  const payload = buildPortalPayload(await snapshot(io), run, req);
  const hash = ackPayloadHash(payload);
  const rec = await io.pb.collection('acknowledgements').create({
    firm: t.firm, matter: t.matter || '', user: t.user, kind, text: ACK_TEXT, payload, payload_hash: hash, browser_task: t.id, status: 'pending', device: '',
  });
  // The page as it is, kept with the request (best effort: an acknowledgement without one still stands).
  try {
    const shot = await io.act({ action: 'screenshot' });
    if (shot?.jpeg && io.screenshotBlob) {
      const fd = new FormData();
      fd.append('screenshot', io.screenshotBlob(shot.jpeg), `ack-${rec.id}.jpg`);
      await io.pb.collection('acknowledgements').update(rec.id, fd);
    }
  } catch { /* no screenshot */ }
  const message = `Nyaya Setu needs your OK to ${WORDS[req.cls].toLowerCase()} on ${payload.site}: ${String(req.intent || req.element.name || '').slice(0, 200)}. Check what will be sent and acknowledge it.`;
  await run.setAsk({ kind: 'ack', message, ack: rec.id, ack_kind: kind });
  run.step('ask', message);
  await io.push?.(t.user, rec.id, t.matter).catch(() => {});
  const started = io.now();
  let told = false;
  const end = async (r: GateResult) => { await run.setAsk(null); return r; };
  while (io.now() - started <= io.waitMs) {
    if (run.aborted()) { await voidAck(io.pb, rec.id, 'Stopped by the lawyer.'); return end({ ok: false, reason: 'stopped', message: 'Stopped by the lawyer.', ack: rec.id }); }
    const a = run.takeAnswer();
    if (a?.outcome === 'stopped') { await voidAck(io.pb, rec.id, 'Stopped by the lawyer.'); return end({ ok: false, reason: 'stopped', message: 'Stopped by the lawyer.', ack: rec.id }); }
    if (a?.outcome === 'denied') { await voidAck(io.pb, rec.id, `Declined${a.note ? `: ${a.note}` : ''}`); run.step('lawyer', `You said no${a.note ? `: ${a.note}` : '.'}`); return end({ ok: false, reason: 'denied', message: `The lawyer did not acknowledge this${a.note ? `: ${a.note}` : ''}. Do not do it. Adjust or call finish and explain.`, ack: rec.id }); }
    if (a && !told) { told = true; run.step('note', 'An approval is not enough here: Nyaya Setu waits for the acknowledgement on the sheet.'); }
    const cur = await io.pb.collection('acknowledgements').getOne(rec.id).catch(() => null);
    if (!cur || cur.status === 'void') { run.step('lawyer', 'You cancelled it.'); return end({ ok: false, reason: 'denied', message: 'The lawyer cancelled this. Do not do it. Adjust or call finish and explain.', ack: rec.id }); }
    if (cur.status === 'given') {
      const now = buildPortalPayload(await snapshot(io), run, req);
      if (cur.payload_hash !== hash || ackPayloadHash(now) !== hash) {
        await voidAck(io.pb, rec.id, 'The page changed after it was acknowledged.');
        run.step('note', 'The page changed after you acknowledged it, so that acknowledgement no longer counts.');
        return end({ ok: false, reason: 'changed', message: 'Something on the page changed after the lawyer acknowledged it (a field, a document or the fee), so the acknowledgement is void. Call read_page, check the form, then try the action again: it will ask for a new acknowledgement.', ack: rec.id });
      }
      run.step('lawyer', 'You acknowledged it.');
      return end({ ok: true, ack: rec.id, payload, hash });
    }
    if (cur.status === 'used') return end({ ok: false, reason: 'denied', message: 'That acknowledgement was already used. Try the action again.', ack: rec.id });
    await io.sleep(io.pollMs);
  }
  await voidAck(io.pb, rec.id, 'No answer in 20 minutes.');
  run.step('lawyer', 'No acknowledgement in 20 minutes.');
  return end({ ok: false, reason: 'timeout', message: 'The lawyer did not acknowledge this in 20 minutes. Do not do it. Call finish and say what is left.', ack: rec.id });
}

/**
 * After the action: the acknowledgement is used (single use), what it covered
 * is cleared (the next submit asks about the next page), and the journey says
 * what was done on which site.
 */
export async function ackUsed(run: AckRun, io: Pick<AckIO, 'pb' | 'now'>, g: Extract<GateResult, { ok: true }>, cls: AckClass, outcome: 'done' | 'failed') {
  await io.pb.collection('acknowledgements').update(g.ack, { status: 'used', used_at: new Date(io.now()).toISOString() }).catch(() => {});
  if (cls !== 'upload') { run.filled.clear(); run.documents = []; }
  const t = run.task;
  if (!t.matter) return;
  const date = new Date(io.now()).toISOString().slice(0, 10);
  await addMatterEvent(io.pb, {
    firm: t.firm, matter: t.matter, date: `${date} 12:00:00.000Z`, kind: 'portal',
    title: `${WORDS[cls]} on ${g.payload.site}${outcome === 'failed' ? ' (did not go through)' : ''}`,
    detail: `${g.payload.action}${g.payload.documents.length ? `. Documents: ${g.payload.documents.map((d) => d.name).join(', ')}` : ''}${g.payload.fee ? `. Fee: ${g.payload.fee}` : ''}`.slice(0, 2000),
    source: 'lisa', status: 'confirmed', actor: t.user, refs: { browser_task: t.id, ack: g.ack }, data: { kind: ACK_KIND[cls], payload_hash: g.hash, site: g.payload.site },
    dedupe: `ack:${g.ack}`,
  });
}
