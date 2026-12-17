// (server-only) Nyaya Setu console: the long-running steps behind the console's
// buttons. Each writes its progress to ns_events and the firm's status, so the
// page can follow along by polling; none of them is awaited by a request.
import { adminPb } from './server';
import { budgetUsd, normaliseLicense } from './license';
import { domainFor, instanceApi, jobJson, nsEvent, runJob } from './console';

async function setFirm(id: string, data: Record<string, unknown>) {
  const pb = await adminPb();
  await pb.collection('ns_firms').update(id, data);
}

/** Containers, then the firm and its admin, then the license. */
export async function provisionFirm(id: string, by: string, retry = false) {
  const pb = await adminPb();
  const f = await pb.collection('ns_firms').getOne<any>(id);
  const license = normaliseLicense(f.license);
  try {
    if (retry) { await nsEvent(id, 'provision.cleanup', 'Removing what the failed attempt left', {}, by); await runJob('destroy', [f.sub, '--only-if', id], 10 * 60_000); }
    const newest = jobJson<{ versions: string[] }>(await runJob('status', ['--json'], 60_000))?.versions?.[0];
    if (!newest) throw new Error('No version is built on the server');
    await nsEvent(id, 'provision.started', `Starting ${domainFor(f.sub)}`, {}, by);
    const job = await runJob('provision', [f.sub, newest, id], 25 * 60_000);
    const out = jobJson<{ version: string; console_key: string; error?: string }>(job);
    if (job.status !== 'done' || !out?.console_key) throw new Error(out?.error || job.log.trim().split('\n').slice(-3).join(' ') || 'Provisioning failed');
    await setFirm(id, { version: out.version, console_key: out.console_key });
    await nsEvent(id, 'provision.containers', `Containers up on ${out.version}`, {}, by);
    const made = await instanceApi<{ links: { email: string; link: string; emailed: boolean }[] }>(f.sub, out.console_key, '/firm', { json: { name: f.name, admin: { name: f.admin_name, email: f.admin_email }, license }, timeoutMs: 120_000 });
    await instanceApi(f.sub, out.console_key, '/license', { method: 'PUT', json: license });
    const invite = made.links[0];
    await nsEvent(id, 'provision.firm', invite ? `Firm set up; invitation ${invite.emailed ? 'emailed' : 'NOT emailed'} to ${invite.email}` : 'Firm already set up', { invite_link: invite?.link || '' }, by);
    await setFirm(id, { status: 'active', last_error: '' });
    await nsEvent(id, 'provision.done', `${domainFor(f.sub)} is live`, {}, by);
  } catch (e: any) {
    await setFirm(id, { status: 'failed', last_error: String(e?.message || e).slice(0, 4000) });
    await nsEvent(id, 'provision.failed', String(e?.message || e).slice(0, 900), {}, by);
  }
}

/** upgrade | rollback | backup | suspend | resume, through the provisioner. */
export async function firmJob(id: string, action: 'upgrade' | 'rollback' | 'backup' | 'suspend' | 'resume', by: string, version = '') {
  const pb = await adminPb();
  const f = await pb.collection('ns_firms').getOne<any>(id);
  const args = action === 'upgrade' ? [f.sub, ...(version ? [version] : [])] : action === 'backup' ? [f.sub, 'manual'] : [f.sub];
  await nsEvent(id, `${action}.started`, `${action[0].toUpperCase()}${action.slice(1)} started${version ? ` (${version})` : ''}`, {}, by);
  const job = await runJob(action, args, 30 * 60_000);
  const out = jobJson<any>(job);
  // Whatever happened, take the version and rollback target from the server.
  const now = jobJson<{ firms: { sub: string; version: string; previous: string }[] }>(await runJob('status', ['--json'], 60_000).catch(() => ({ output: '' } as any)))?.firms?.find((x) => x.sub === f.sub);
  if (now) await setFirm(id, { version: now.version, previous_version: now.previous || '' });
  if (job.status !== 'done') {
    await setFirm(id, { last_error: job.log.trim().split('\n').slice(-4).join(' ').slice(0, 4000) });
    await nsEvent(id, `${action}.failed`, `${action} failed`, { log: job.log.slice(-4000) }, by);
    return;
  }
  const patch: Record<string, unknown> = { last_error: '' };
  if (action === 'upgrade' && out) { patch.version = out.version; patch.previous_version = out.previous; }
  if (action === 'rollback' && out) { patch.version = out.version; patch.previous_version = ''; }
  if (action === 'suspend') patch.status = 'suspended';
  if (action === 'resume') patch.status = 'active';
  if (action === 'backup') patch.last_backup = `${new Date().toISOString()} ${job.output.trim().split('\n').pop()}`;
  await setFirm(id, patch);
  await nsEvent(id, `${action}.done`, action === 'upgrade' ? `Upgraded to ${out?.version}` : action === 'rollback' ? `Rolled back to ${out?.version}` : `${action} done`, {}, by);
}

/** Pull each live firm's usage into the console (every 10 minutes). */
export async function refreshUsage() {
  const pb = await adminPb();
  const firms = await pb.collection('ns_firms').getFullList<any>({ filter: 'status = "active" || status = "suspended"' });
  for (const f of firms) {
    if (!f.console_key || f.status !== 'active') continue;
    try {
      const usage = await instanceApi(f.sub, f.console_key, '/usage', { timeoutMs: 30_000 });
      await pb.collection('ns_firms').update(f.id, { usage, usage_at: new Date().toISOString() });
    } catch (e: any) {
      await pb.collection('ns_firms').update(f.id, { usage: { ...(f.usage || {}), error: String(e?.message || e).slice(0, 300) }, usage_at: new Date().toISOString() });
    }
  }
}

/** 02:00 IST: firms with auto-upgrade on move to the newest built version. */
export async function autoUpgrade() {
  const pb = await adminPb();
  const versions = (jobJson<{ versions: string[] }>(await runJob('status', ['--json'], 60_000))?.versions || []).filter(Boolean);
  const newest = versions[0];
  if (!newest) return;
  const firms = await pb.collection('ns_firms').getFullList<any>({ filter: 'status = "active" && auto_upgrade = true' });
  for (const f of firms) if (f.version && f.version !== newest) await firmJob(f.id, 'upgrade', 'auto-upgrade', newest);
}

/** Every 10 minutes usage; once a night, auto-upgrade. Console only. */
export function startConsoleScheduler() {
  let lastUpgradeDay = '';
  const tick = async () => {
    try { await refreshUsage(); } catch (e: any) { console.error('[console] usage', e?.message || e); }
    const ist = new Date(Date.now() + 330 * 60_000);
    const day = ist.toISOString().slice(0, 10);
    if (ist.getUTCHours() === 2 && lastUpgradeDay !== day) {
      lastUpgradeDay = day;
      try { await autoUpgrade(); } catch (e: any) { console.error('[console] auto-upgrade', e?.message || e); }
    }
  };
  setTimeout(tick, 60_000);
  setInterval(tick, 10 * 60_000);
}

export { budgetUsd };
