// Quick API routes for the lawyer workflow (engine/src/quick.ts mounts them).
// Internal only: the app authenticates the lawyer, checks the matter boundary
// and calls these with ENGINE_KEY; each route re-checks ownership here.
import { db } from '../pb.js';
import { terms } from '../country.js';
import { audit, sha256 } from '../audit.js';
import { openRouterSpend } from '../llm.js';
import { connectorFor, loadConnector } from './connector.js';
import { attachment, createDraftReply, getMessage, rawMessage } from './mail.js';
import { insertEvent } from './calendar.js';
import { writeBrief } from './brief.js';
import { zdrStatus } from './zdr.js';
import { importDriveFiles, pickerToken } from './drive.js';
import { decisionModel } from './decide.js';
import { refreshCauselists } from './causelist.js';

const err = (status: number, message: string) => Object.assign(new Error(message), { status });
const SOURCE_EXT = /\.(pdf|docx|doc|rtf|odt|txt|md|json|xml|htm|html|eml|msg|xlsx|xlsm|xlsb|xls|ods|csv|tsv|pptx|odp|png|jpg|jpeg|gif|bmp|tif|tiff|webp|heic|heif)$/i;
const MAX_BYTES = 25 * 1024 * 1024;

async function ownItem(b: any) {
  const pb = await db();
  const item = await pb.collection('inbox_items').getOne<any>(String(b.item || '')).catch(() => null);
  if (!item || item.user !== b.user?.id || item.firm !== b.firm) throw err(404, 'Email not found');
  return item;
}

/** Save Nyaya Setu's reply (as edited by the lawyer) as a draft in their own mailbox. Never sent. */
async function inboxDraft(b: any) {
  const pb = await db();
  const item = await ownItem(b);
  const body = String(b.body || '').trim();
  if (body.length < 2 || body.length > 20000) throw err(400, 'Write the reply first');
  const c = await loadConnector(item.connector);
  if (!(c.features || []).includes('mail')) throw err(409, 'This connection has no mail permission');
  const msg = await getMessage(c, item.message_id);
  const d = await createDraftReply(c, msg, body);
  await pb.collection('inbox_items').update(item.id, { read: { ...(item.read || {}), reply: body, draft_id: d.id, draft_url: d.url } });
  await audit({ firm: b.firm, actorType: 'user', actor: b.user.id, actorLabel: b.user.name, type: 'email.draft_saved', summary: `${b.user.name} saved a draft reply in their mailbox (not sent)`, resourceType: 'inbox_item', resourceId: item.id });
  return { draft: d.id, url: d.url };
}

/** Bring an email (as .eml) and chosen attachments into a matter as sources. */
async function inboxImport(b: any) {
  const pb = await db();
  const item = await ownItem(b);
  const matter = await pb.collection('matters').getOne<any>(String(b.matter || '')).catch(() => null);
  if (!matter || matter.firm !== b.firm || !(matter.team || []).includes(b.user.id) || (matter.walled_users || []).includes(b.user.id)) throw err(404, `${terms().Matter} not found`);
  if (item.queue === 'quarantine' && !b.release) throw err(409, 'Quarantined email is not imported. Release it first if you trust it.');
  const c = await loadConnector(item.connector);
  const wanted = new Set<string>((b.attachments || []).map(String));
  const created: string[] = [];
  const skipped: string[] = [];
  const add = async (name: string, bytes: Buffer, mime: string, folder: string) => {
    const hash = sha256(bytes);
    const dup = await pb.collection('sources').getList(1, 1, { filter: pb.filter('matter = {:m} && content_hash = {:h}', { m: matter.id, h: hash }), fields: 'id' });
    if (dup.items.length) { skipped.push(`${name} (already on the ${terms().matter})`); return; }
    const isEmail = /\.(eml|msg)$/i.test(name);
    const form = new FormData();
    const fields: Record<string, string> = {
      matter: matter.id, title: name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 480), filename: name, folder, kind: isEmail ? 'correspondence' : 'other',
      status: 'queued', origin: 'email', trust: 'untrusted', version: '1', version_no: '1', received_at: new Date(item.received_at || Date.now()).toISOString(),
      uploaded_by: b.user.id, inbox_item: item.id, mime,
    };
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(bytes)], { type: mime || 'application/octet-stream' }), name);
    const rec = await pb.collection('sources').create(form);
    created.push(rec.id);
  };
  if (b.include_email !== false) {
    const raw = await rawMessage(c, item.message_id);
    const safe = (item.subject || 'email').replace(/[^\w .,()-]+/g, ' ').trim().slice(0, 80) || 'email';
    await add(`${safe}.eml`, raw, 'message/rfc822', 'correspondence');
  }
  for (const a of (item.attachments || []).filter((a: any) => wanted.has(a.id))) {
    if (a.risky) { skipped.push(`${a.name} (${a.risky})`); continue; }
    if (!SOURCE_EXT.test(a.name)) { skipped.push(`${a.name} (file type not supported)`); continue; }
    if (a.size > MAX_BYTES) { skipped.push(`${a.name} (over 25 MB)`); continue; }
    await add(a.name, await attachment(c, item.message_id, { id: a.id, name: a.name, size: a.size, mime: a.mime }), a.mime, 'correspondence');
  }
  await pb.collection('inbox_items').update(item.id, { matter: matter.id, status: 'imported', triaged_by: 'lawyer', decided_by: b.user.id, ...(b.release ? { queue: 'matters' } : {}) });
  await audit({ firm: b.firm, matter: matter.id, actorType: 'user', actor: b.user.id, actorLabel: b.user.name, type: 'source.added', summary: `${b.user.name} imported an email${created.length > 1 ? ` and ${created.length - 1} attachment(s)` : ''} from their mailbox: ${String(item.subject || '').slice(0, 200)}`, resourceType: 'source', resourceId: created[0] || '' });
  return { created, skipped };
}

/** "Add to my calendar": a hearing or deadline into the lawyer's own calendar (needs the write permission). */
async function calendarAdd(b: any) {
  const pb = await db();
  const d = await pb.collection('deadlines').getOne<any>(String(b.deadline || ''), { expand: 'matter' }).catch(() => null);
  const m = d?.expand?.matter;
  if (!d || !m || m.firm !== b.firm || !(m.team || []).includes(b.user.id) || (m.walled_users || []).includes(b.user.id)) throw err(404, 'Not found');
  const c = await connectorFor(b.user.id, 'calendar_write');
  if (!c) throw err(409, 'Connect your calendar with "Add events" turned on first (Settings, Mail and calendar).');
  const due = new Date(String(d.due).replace(' ', 'T')).toISOString();
  const label = d.kind === 'hearing' ? 'Hearing' : 'Deadline';
  // "Hearing: interim injunction" stays as is; a bare title gets the label.
  const title = `${new RegExp(`^${label}\\b`, 'i').test(String(d.title)) ? d.title : `${label}: ${d.title}`} (${m.name})`.slice(0, 250);
  const allDay = !!d.all_day || d.kind !== 'hearing';
  const ev = await insertEvent(c, { title, start: due, allDay, location: d.court || '', description: `Nyaya Setu ${terms().matter}: ${m.name}${m.number ? ` (${m.number})` : ''}` });
  // Our own event: linked to its matter from the start, so the next sync does not propose the link.
  await pb.collection('calendar_events').create({
    firm: b.firm, user: b.user.id, connector: c.id, provider_id: ev.id, etag: '', title, start: due, end: allDay ? '' : new Date(Date.parse(due) + 3600_000).toISOString(),
    all_day: allDay, location: d.court || '', web_link: ev.url, status: 'confirmed', busy: true, matter: m.id,
  }).catch(() => {});
  await audit({ firm: b.firm, matter: m.id, actorType: 'user', actor: b.user.id, actorLabel: b.user.name, type: 'calendar.event_added', summary: `${b.user.name} added "${String(d.title).slice(0, 120)}" to their own calendar`, resourceType: 'deadline', resourceId: d.id });
  return { id: ev.id, url: ev.url };
}

async function briefNow(b: any) {
  const pb = await db();
  const user = await pb.collection('users').getOne<any>(b.user.id, { fields: 'id,firm,name,email,role,timezone' });
  if (user.firm !== b.firm) throw err(404, 'Not found');
  const kind = b.kind === 'evening' ? 'evening' : b.kind === 'morning' ? 'morning' : 'on_demand';
  return writeBrief(user, kind, { channels: [] });
}

/** Admin, Model governance: the live ZDR check and where OpenRouter money went. */
async function workflowStatus() {
  const s = openRouterSpend();
  return { zdr: zdrStatus(), spend: { spent: s.spent, budget: s.budget, by_purpose: s.byPurpose }, decision_model: decisionModel() };
}

export const WORKFLOW_ROUTES: Record<string, (b: any) => Promise<unknown>> = {
  '/quick/inbox_draft': inboxDraft,
  '/quick/inbox_import': inboxImport,
  '/quick/calendar_add': calendarAdd,
  '/quick/brief_now': briefNow,
  '/quick/workflow_status': workflowStatus,
  '/quick/drive_token': async (b: any) => (await pickerToken(b.user.id)) || { token: '' },
  // Any signed-in lawyer on the site may ask (the lists are public); the app checks the site and the date.
  '/quick/causelist_refresh': async (b: any) => ({ runs: await refreshCauselists({ date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? String(b.date) : undefined }) }),
  '/quick/drive_import': (b: any) => importDriveFiles({ firm: b.firm, user: b.user, matter: String(b.matter || ''), files: Array.isArray(b.files) ? b.files : [] }),
};
