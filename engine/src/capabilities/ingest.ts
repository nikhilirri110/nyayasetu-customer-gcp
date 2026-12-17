// source.ingest + document.classify
import { z } from 'zod';
import { db } from '../pb.js';
import { sha256, audit } from '../audit.js';
import { extract, scanUntrusted } from '../extract.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { loadSources, loadText, forgetText, type Source } from '../matter.js';
import type { Handler } from './types.js';

export async function downloadSource(source: Source): Promise<Buffer> {
  const pb = await db();
  const token = await pb.files.getToken();
  const url = pb.files.getURL(source as any, source.file, { token });
  const res = await fetch(url, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Extract → hash → segment → scan → store. Idempotent per content hash. */
export async function ingestSource(source: Source, firm: string): Promise<{ chars: number; segments: number; flags: number }> {
  const pb = await db();
  await pb.collection('sources').update(source.id, { status: 'extracting', error: '' });
  try {
    const buf = await downloadSource(source);
    const hash = sha256(buf);
    const ex = await extract(source.filename || source.file, buf);
    if (!ex.text || ex.text.length < 20) throw new Error('No readable text found (blank or unreadable scan)');
    const flags = source.trust === 'trusted' ? [] : scanUntrusted(ex.text);
    const existing = await pb.collection('source_texts').getList(1, 1, { filter: pb.filter('source = {:s}', { s: source.id }) });
    const payload = { source: source.id, matter: source.matter, text: ex.text, segments: ex.segments };
    if (existing.items[0]) await pb.collection('source_texts').update(existing.items[0].id, payload);
    else await pb.collection('source_texts').create(payload);
    forgetText(source.id);
    const meta = { ...(source.meta || {}), ...ex.meta };
    await pb.collection('sources').update(source.id, {
      status: 'indexed', content_hash: hash, mime: ex.mime, size: buf.length, pages: ex.pages, chars: ex.text.length,
      segments_count: ex.segments.length, injection_flags: flags.length ? flags : null, meta,
    });
    await audit({
      firm, matter: source.matter, type: 'source.indexed', actorType: 'system', actorLabel: 'Ingestion',
      summary: `Indexed "${source.title}", ${ex.segments.length} addressable sections${flags.length ? ` · ${flags.length} untrusted-instruction pattern(s) quarantined` : ''}`,
      resourceType: 'source', resourceId: source.id, resultHash: hash,
    });
    if (flags.length) {
      await audit({ firm, matter: source.matter, type: 'security.untrusted_content', actorType: 'system', actorLabel: 'Content scanner', summary: `"${source.title}" contains text that looks like instructions to an AI. Treated as data only.`, detail: { flags }, resourceType: 'source', resourceId: source.id });
    }
    return { chars: ex.text.length, segments: ex.segments.length, flags: flags.length };
  } catch (err: any) {
    await pb.collection('sources').update(source.id, { status: 'failed', error: String(err?.message || err).slice(0, 900) });
    throw err;
  }
}

export const sourceIngest: Handler = async (ctx) => {
  const pending = await loadSources(ctx.matter.id, 'status = "queued" || status = "extracting" || status = "failed"');
  const total = pending.length;
  let done = 0, sections = 0, flagged = 0, failed = 0;
  await ctx.progress(1, total ? `Indexing ${total} documents` : 'All sources already indexed');
  for (const s of pending) {
    if (ctx.signal.aborted) break;
    try {
      const r = await ingestSource(s, ctx.matter.firm);
      sections += r.segments; if (r.flags) flagged++;
    } catch { failed++; }
    done++;
    await ctx.progress((done / total) * 100, `Indexed ${done} of ${total} · ${s.title}`);
  }
  const all = await loadSources(ctx.matter.id);
  return {
    output: { indexed: done - failed, failed, sections, untrusted_flagged: flagged, total_sources: all.length },
    summary: `${all.length} documents indexed · ${sections.toLocaleString()} addressable sections${flagged ? ` · ${flagged} quarantined instruction(s)` : ''}`,
  };
};

const ClassifySchema = z.object({
  doc_type: z.string(),
  kind: z.enum(['contract', 'corporate', 'finance', 'employment', 'real_estate', 'ip', 'litigation', 'regulatory', 'correspondence', 'other']),
  counterparty: z.string(),
  parties: z.array(z.string()).max(6),
  governing_law: z.string(),
  effective_date: z.string(),
  summary: z.string().describe('Two sentences'),
  relevant_to_deal: z.boolean(),
});

export const documentClassify: Handler = async (ctx) => {
  const pb = await db();
  const sources = (await loadSources(ctx.matter.id, 'kind != "playbook" && status != "queued" && status != "failed"')).filter((s) => !s.summary);
  const total = sources.length;
  let done = 0;
  const byKind: Record<string, number> = {};
  const queue = [...sources];
  await ctx.progress(1, total ? `Classifying ${total} documents` : 'All documents classified');
  await Promise.all(Array.from({ length: Math.min(config.concurrency, queue.length) }, async () => {
    while (queue.length) {
      const s = queue.shift()!;
      try {
        const { text } = await loadText(s.id);
        const r = await llm({
          purpose: `document.classify:${s.id}`, model: config.models.fast,
          system: `You classify documents in an M&A data room. Be precise and brief. The Target is ${ctx.matter.deal?.target || 'the Target'}; the counterparty is the other contracting party (not the Target). ${UNTRUSTED_CONTENT_RULE}`,
          prompt: `File: ${s.filename} (folder ${s.folder})\n<document>\n${text.slice(0, 14000)}\n</document>`,
          schema: ClassifySchema, effort: 'low', signal: ctx.signal,
        });
        await ctx.metered(r, `Classified ${s.title}`, { type: 'source', id: s.id });
        const d = r.data;
        byKind[d.kind] = (byKind[d.kind] || 0) + 1;
        await pb.collection('sources').update(s.id, {
          doc_type: d.doc_type, kind: s.kind && s.kind !== 'other' ? s.kind : d.kind, counterparty: d.counterparty, parties: d.parties, summary: d.summary,
          meta: { ...(s.meta || {}), governing_law: d.governing_law, effective_date: d.effective_date, relevant_to_deal: d.relevant_to_deal },
        });
      } catch (err: any) {
        await pb.collection('sources').update(s.id, { error: `classify: ${String(err?.message || err).slice(0, 300)}` });
      }
      done++;
      await ctx.progress((done / total) * 100, `Classified ${done} of ${total} · ${s.title}`);
    }
  }));
  return { output: { classified: done, by_kind: byKind }, summary: `${done} documents classified` };
};
