// Firm exit: matter export and delete, legal hold and firm offboarding. The
// pure rules (who may, what changes, when the purge is due), safe on the
// client, the server and in tests. The engine does the heavy work
// (engine/src/workflow/exit.ts): building zips and purging.
//
// A deleted matter is hidden everywhere at once (PocketBase rules, migration
// 1790002610; requireMatter and teamMatter on the server) and can be restored
// for GRACE_DAYS. Then the engine removes its records and files for good and
// keeps a tombstone (ids, who, when, counts; no content). A legal hold blocks
// both steps.
import type { MatterRecord, UserRecord } from './types';
import { terms } from '@/lib/os/country';

export const DELETED = 'deleted' as const;
export const GRACE_DAYS = 30;
/** How long an export's download stays open. */
export const EXPORT_DAYS = { matter: 2, firm: 7 } as const;
/** Firm offboarding: the default and the bounds of the grace period before the purge. */
export const OFFBOARD_DAYS = { default: 30, min: 7, max: 180 } as const;

/** PocketBase filter: matters that are neither archived nor deleted. */
export const LIVE_MATTER = 'status != "archived" && status != "deleted"';
export const NOT_DELETED = 'status != "deleted"';

type MatterLike = Pick<MatterRecord, 'id' | 'firm' | 'name'> & Partial<Pick<MatterRecord, 'status' | 'team' | 'walled_users' | 'responsible_partner'>> & {
  legal_hold?: boolean; deleted_from?: string; purge_after?: string;
};
type Person = Pick<UserRecord, 'id' | 'firm' | 'role'>;

const err = (status: number, message: string) => Object.assign(new Error(message), { status });
const RESTORABLE = ['onboarding', 'active', 'on_hold', 'closed', 'archived'];

export const isDeleted = (m?: { status?: string } | null) => m?.status === DELETED;
export const onHold = (m?: { legal_hold?: boolean } | null) => m?.legal_hold === true;
const walled = (u: Person, m: MatterLike) => (m.walled_users || []).includes(u.id);
const onTeam = (u: Person, m: MatterLike) => (m.team || []).includes(u.id);

/** Matter export: a partner or admin on the team (or the responsible partner), not walled, matter not deleted. */
export function exportRefusal(u: Person, m: MatterLike): string | null {
  if (u.firm !== m.firm) return `${terms().Matter} not found`;
  if (isDeleted(m)) return `${terms().Matter} not found`;
  if (walled(u, m)) return `You are screened from this ${terms().matter} by an ethical wall`;
  if (!onTeam(u, m)) return `You are not on this ${terms().matter} team`;
  if (!['partner', 'admin'].includes(u.role) && m.responsible_partner !== u.id) return `Only a partner or admin on the ${terms().matter} can export it`;
  return null;
}

/** Delete, restore and legal hold: a firm admin of the matter's firm who is not walled from it. */
export function adminRefusal(u: Person, m: MatterLike): string | null {
  if (u.firm !== m.firm) return `${terms().Matter} not found`;
  if (u.role !== 'admin') return 'Only a firm admin can do this';
  if (walled(u, m)) return `You are screened from this ${terms().matter} by an ethical wall`;
  return null;
}

/** The typed confirmation: the matter name, ignoring case and extra spaces. */
export function namesMatch(typed: string, name: string): boolean {
  const n = (s: string) => String(s || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  return !!n(name) && n(typed) === n(name);
}

/** Field changes to soft delete a matter. Throws 409 on legal hold or when already deleted, 400 on a wrong name. */
export function deletePatch(m: MatterLike, by: Pick<UserRecord, 'id'>, confirm: string, now = new Date()) {
  if (isDeleted(m)) throw err(409, `This ${terms().matter} is already deleted`);
  if (onHold(m)) throw err(409, `This ${terms().matter} is on legal hold. Remove the hold before deleting it.`);
  if (!namesMatch(confirm, m.name)) throw err(400, `Type the ${terms().matter} name exactly to confirm`);
  const from = RESTORABLE.includes(String(m.status)) ? String(m.status) : 'active';
  return {
    status: DELETED,
    deleted_from: from,
    deleted_at: now.toISOString(),
    deleted_by: by.id,
    purge_after: new Date(now.getTime() + GRACE_DAYS * 86400_000).toISOString(),
  };
}

/** Field changes to restore a deleted matter to the status it had. */
export function restorePatch(m: MatterLike) {
  if (!isDeleted(m)) throw err(409, `This ${terms().matter} is not deleted`);
  const to = RESTORABLE.includes(String(m.deleted_from)) ? String(m.deleted_from) : 'active';
  return { status: to as MatterRecord['status'], deleted_from: '', deleted_at: '', deleted_by: '', purge_after: '' };
}

/** Place or lift a legal hold. A hold on a deleted matter stops its purge. */
export function holdPatch(m: MatterLike, by: Pick<UserRecord, 'id'>, on: boolean, note = '', now = new Date()) {
  if (on && onHold(m)) throw err(409, `This ${terms().matter} is already on legal hold`);
  if (!on && !onHold(m)) throw err(409, `This ${terms().matter} is not on legal hold`);
  return on
    ? { legal_hold: true, legal_hold_note: note.slice(0, 1000), legal_hold_by: by.id, legal_hold_at: now.toISOString() }
    : { legal_hold: false, legal_hold_note: '', legal_hold_by: '', legal_hold_at: '' };
}

const time = (s?: string) => Date.parse(String(s || '').replace(' ', 'T')) || 0;

/** The engine purges a deleted matter once its grace period is over, unless it is on hold. */
export function purgeDue(m: MatterLike, now = new Date()): boolean {
  return isDeleted(m) && !onHold(m) && !!time(m.purge_after) && time(m.purge_after) <= now.getTime();
}

export function exportExpiry(scope: 'matter' | 'firm', now = new Date()): string {
  return new Date(now.getTime() + EXPORT_DAYS[scope] * 86400_000).toISOString();
}

type FirmLike = { name: string; status?: string; offboard_after?: string; purged_at?: string };

/** Offboarding: only a suspended or cancelled firm, not already scheduled or purged, with the firm name typed. */
export function offboardRefusal(f: FirmLike, confirm: string, days: number): string | null {
  if (f.purged_at) return 'This firm has already been removed';
  if (f.offboard_after) return 'Offboarding is already scheduled';
  if (f.status !== 'suspended' && f.status !== 'cancelled') return 'Suspend or cancel the firm first';
  if (!Number.isInteger(days) || days < OFFBOARD_DAYS.min || days > OFFBOARD_DAYS.max) return `Choose ${OFFBOARD_DAYS.min} to ${OFFBOARD_DAYS.max} days`;
  if (!namesMatch(confirm, f.name)) return 'Type the firm name exactly to confirm';
  return null;
}

export function offboardAfter(days: number, now = new Date()): string {
  return new Date(now.getTime() + days * 86400_000).toISOString();
}

/** Matters Nyaya Setu and lists may show: never deleted ones. */
export function withoutDeleted<T extends { status?: string }>(list: T[]): T[] {
  return list.filter((m) => !isDeleted(m));
}
