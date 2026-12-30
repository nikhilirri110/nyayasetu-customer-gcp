// Customer approval and rollout bookkeeping for dedicated Type 3 GCP and AWS firms.
// The Ansible runner consumes approved ns_update_targets records; it never
// receives approval tokens or customer environment values.
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { sendEmail } from './mailer';
import { escapeHtml } from './account-email';
import { adminPb } from './server';

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const repoCompare = (previous: string, next: string) =>
  `https://github.com/nikhilirri110/nyayasetu-customer-gcp/compare/${encodeURIComponent(previous)}...${encodeURIComponent(next)}`;
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const validEmail = (value: unknown): value is string => typeof value === 'string' &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;

function appUrl() {
  const value = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(value)) throw new Error('update_email_not_configured');
  return value;
}

export function validReleaseSha(value: unknown): value is string {
  return sha.safeParse(value).success;
}

export type UpdateProvider = 'gcp' | 'aws' | 'all';
const firmFilter = (provider: UpdateProvider) =>
  'deployment_type = "type3" && status = "active" && ' +
  (provider === 'all' ? '(cloud_provider = "gcp" || cloud_provider = "aws")' : 'cloud_provider = "' + provider + '"');

function targetBinding(firm: any) {
  const provider = String(firm.cloud_provider || '');
  return {
    provider, instance: String(firm.instance_name || ''), url: String(firm.firm_url || '').replace(/\/$/, ''),
    project: String((provider === 'gcp' ? firm.gcp_project_id : firm.aws_account_id) || ''),
    location: String((provider === 'gcp' ? firm.gcp_zone : firm.aws_region) || ''),
  };
}

export async function eligibleType3UpdateFirms() {
  const pb = await adminPb();
  const firms = await pb.collection('ns_firms').getFullList<any>({
    filter: firmFilter('all'),
    sort: 'name',
  });
  return firms.map((firm) => ({
    firm: String(firm.name || firm.sub),
    sub: String(firm.sub || ''),
    current_release: String(firm.version || ''),
    provider: String(firm.cloud_provider),
  }));
}

export async function createType3UpdateRollout(releaseSha: string, releaseNotes: string, createdBy: string, provider: UpdateProvider = 'gcp') {
  if (!['gcp', 'aws', 'all'].includes(provider)) throw new Error('invalid_provider');
  if (!validReleaseSha(releaseSha)) throw new Error('invalid_release');
  const notes = releaseNotes.trim();
  if (notes.length < 20 || notes.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(notes)) throw new Error('invalid_release_notes');
  const baseUrl = appUrl();
  const pb = await adminPb();
  const firms = await pb.collection('ns_firms').getFullList<any>({
    filter: firmFilter(provider),
    sort: 'name',
  });
  if (!firms.length) throw new Error('no_eligible_firms');
  if (firms.some(firm => !/^[a-f0-9]{7,40}$/.test(String(firm.version || '')))) {
    throw new Error('firm_version_missing');
  }
  const invalid = firms.filter((firm) => !validEmail(firm.admin_email) || !firm.firm_url || !firm.instance_name || !targetBinding(firm).project || !targetBinding(firm).location);
  if (invalid.length) throw new Error('firm_contact_or_url_missing');

  const running = await pb.collection('ns_update_rollouts').getFullList<any>({
    filter: 'status = "awaiting_approval" || status = "running"',
    fields: 'id',
    perPage: 1,
  });
  if (running.length) throw new Error('rollout_already_active');

  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const rollout = await pb.collection('ns_update_rollouts').create({
    release_sha: releaseSha,
    release_notes: notes,
    status: 'awaiting_approval',
    created_by: createdBy,
    target_count: firms.length,
    approved_count: 0,
    detail: { providers: provider === 'all' ? ['gcp', 'aws'] : [provider], notification_failures: 0 },
  });
  let sent = 0;
  let failed = 0;
  for (const firm of firms) {
    const token = randomBytes(32).toString('hex');
    const target = await pb.collection('ns_update_targets').create({
      rollout: rollout.id,
      firm: firm.id,
      firm_id: firm.id,
      firm_sub: firm.sub,
      firm_name: firm.name,
      recipient: firm.admin_email,
      previous_version: String(firm.version || ''),
      release_sha: releaseSha,
      token_hash: tokenHash(token),
      status: 'pending',
      expires,
      attempt: 0,
      detail: { target: targetBinding(firm) },
    });
    const reviewUrl = `${baseUrl}/firm-update-review?token=${token}`;
    const short = releaseSha.slice(0, 12);
    const note = 'This link is specific to this firm and release. Opening it does not approve the update. The update starts only after you choose Approve.';
    const result = await sendEmail({
      to: { address: firm.admin_email, name: firm.admin_name || '' },
      subject: `Approve Nyaya Setu update ${short} for ${firm.name}`,
      text: [
        `Nyaya Setu has prepared application release ${short} for ${firm.name}.`,
        `Installed release: ${firm.version || 'not recorded'}\nProposed release: ${releaseSha}`,
        ...(firm.version && /^[a-f0-9]{7,60}$/i.test(String(firm.version)) ? [`Code comparison: ${repoCompare(String(firm.version), releaseSha)}`] : []),
        `What changes:\n${notes}`,
        `Review the release and approve or decline it here: ${reviewUrl}`,
        `Approval expires on ${new Date(expires).toUTCString()}.`,
        note,
      ].join('\n\n'),
      html: `<p>Nyaya Setu has prepared application release <code>${short}</code> for ${escapeHtml(firm.name)}.</p>` +
        `<p>Installed release: <code>${escapeHtml(String(firm.version || 'not recorded'))}</code><br>Proposed release: <code>${escapeHtml(releaseSha)}</code></p>` +
        (firm.version && /^[a-f0-9]{7,60}$/i.test(String(firm.version)) ? `<p><a href="${escapeHtml(repoCompare(String(firm.version), releaseSha))}">View code changes between these releases</a></p>` : '') +
        `<p><b>What changes:</b></p><p>${escapeHtml(notes).replaceAll('\n', '<br>')}</p>` +
        `<p><a href="${escapeHtml(reviewUrl)}">Review this update</a></p>` +
        `<p>Approval expires on ${escapeHtml(new Date(expires).toUTCString())}.</p>` +
        `<p>${escapeHtml(note)}</p>`,
    });
    if (result.sent) sent++;
    else {
      failed++;
      await pb.collection('ns_update_targets').update(target.id, {
        status: 'email_failed',
        last_error: result.reason,
      });
    }
  }
  await pb.collection('ns_update_rollouts').update(rollout.id, {
    detail: { providers: provider === 'all' ? ['gcp', 'aws'] : [provider], notification_failures: failed },
  });
  if (!sent) {
    await pb.collection('ns_update_rollouts').update(rollout.id, { status: 'failed', finished_at: new Date().toISOString() });
    throw new Error('all_notifications_failed');
  }
  return { id: String(rollout.id), targets: firms.length, notified: sent, notificationFailures: failed, release: releaseSha };
}

export async function lookupUpdateApproval(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const pb = await adminPb();
  const target = await pb.collection('ns_update_targets')
    .getFirstListItem(pb.filter('token_hash = {:hash}', { hash: tokenHash(token) })).catch(() => null);
  if (!target) return null;
  if (target.status === 'pending' && Date.parse(target.expires) <= Date.now()) {
    await pb.collection('ns_update_targets').update(target.id, { status: 'expired' }).catch(() => {});
    return { status: 'expired' as const };
  }
  const rollout = await pb.collection('ns_update_rollouts').getOne(String(target.rollout)).catch(() => null);
  if (!rollout) return null;
  return {
    id: String(target.id),
    firm: String(target.firm_name || ''),
    release: String(target.release_sha || ''),
    provider: String(target.detail?.target?.provider || 'gcp'),
    previousRelease: String(target.previous_version || ''),
    status: String(target.status || ''),
    summary: String(rollout.release_notes || ''),
    expires: String(target.expires || ''),
  };
}

export async function respondToUpdateApproval(token: string, decision: 'approve' | 'decline') {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('invalid_or_expired');
  const pb = await adminPb();
  const target = await pb.collection('ns_update_targets')
    .getFirstListItem(pb.filter('token_hash = {:hash}', { hash: tokenHash(token) })).catch(() => null);
  if (!target || target.status !== 'pending' || Date.parse(target.expires) <= Date.now()) {
    if (target?.status === 'pending') await pb.collection('ns_update_targets').update(target.id, { status: 'expired' }).catch(() => {});
    throw new Error('invalid_or_expired');
  }
  const now = new Date().toISOString();
  await pb.collection('ns_update_targets').update(target.id, {
    status: decision === 'approve' ? 'approved' : 'declined',
    approved_at: decision === 'approve' ? now : '',
  });
  await refreshRollout(String(target.rollout)).catch(() => {});
  return { decision, firm: String(target.firm_name || ''), release: String(target.release_sha || '') };
}

export async function refreshRollout(rolloutId: string) {
  const pb = await adminPb();
  const targets = await pb.collection('ns_update_targets').getFullList<any>({
    filter: pb.filter('rollout = {:id}', { id: rolloutId }),
  });
  const approved = targets.filter((t: any) => ['approved', 'running', 'succeeded', 'failed', 'blocked'].includes(t.status)).length;
  const open = targets.some((t: any) => ['pending', 'approved', 'running'].includes(t.status));
  const success = targets.filter((t: any) => t.status === 'succeeded').length;
  let status = 'awaiting_approval';
  if (open && approved) status = 'running';
  else if (!open) status = success === targets.length && success > 0 ? 'succeeded'
    : success > 0 ? 'partial' : approved > 0 ? 'failed' : 'cancelled';
  await pb.collection('ns_update_rollouts').update(rolloutId, {
    status,
    approved_count: approved,
    ...(open ? { finished_at: '' } : { finished_at: new Date().toISOString() }),
  });
}

export async function recentType3UpdateRollouts() {
  const pb = await adminPb();
  const rollouts = await pb.collection('ns_update_rollouts').getList<any>(1, 10, { sort: '-created' });
  return Promise.all((rollouts.items || []).map(async (rollout: any) => {
    const targets = await pb.collection('ns_update_targets').getFullList<any>({
      filter: pb.filter('rollout = {:id}', { id: rollout.id }),
      sort: 'firm_name',
    });
    return {
      id: String(rollout.id), release: String(rollout.release_sha), status: String(rollout.status),
      created: String(rollout.created), created_by: String(rollout.created_by),
      targets: targets.map((t: any) => ({
        firm: String(t.firm_name), sub: String(t.firm_sub), status: String(t.status),
        provider: String(t.detail?.target?.provider || 'gcp'),
        previousRelease: String(t.previous_version || ''),
        approved_at: String(t.approved_at || ''), started_at: String(t.started_at || ''),
        finished_at: String(t.finished_at || ''), last_error: String(t.last_error || ''),
      })),
    };
  }));
}
