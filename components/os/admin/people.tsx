'use client';
// People: firm accounts: roles, deactivation, reset links, and which matters
// each lawyer is on or walled from. People are added by the platform owner.
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Lock, MoreHorizontal, Link2 } from 'lucide-react';
import { Avatar, Pill, SectionTitle } from '@/components/os/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useLiveList } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import { relTime } from '@/lib/os/format';
import type { MatterRecord, Role } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { TableSkeleton } from './shared';
import { terms } from '@/lib/os/country';

const ROLE_LABEL: Record<Role, string> = { partner: 'Partner', associate: 'Associate', paralegal: 'Paralegal', knowledge: 'Knowledge', admin: 'Admin' };
const ROLES = Object.keys(ROLE_LABEL) as Role[];

/** Quiet on pointer devices until the row is hovered or focused; always visible on touch. */
const REVEAL = 'opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100';

type Person = { id: string; name: string; email: string; role: Role; title: string; office: string; initials: string; disabled: boolean; created: string };
type Invite = { id: string; kind: 'invite' | 'reset'; email: string; name: string; role: string; expires: string; created: string; invitedBy: string };
type Directory = { users: Person[]; invites: Invite[]; canManage: boolean; me: string; seats?: number; plan?: string };

export function People() {
  const [dir, setDir] = React.useState<Directory | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const { items: matters, loading } = useLiveList<MatterRecord>('matters', { sort: 'name' });

  // Two-step sign-in: the firm switch and who has it on (admins and partners see it).
  const [tf, setTf] = React.useState<{ required: boolean; people: Record<string, boolean> } | null>(null);
  const loadTf = React.useCallback(() => osApi<{ required: boolean; people: Record<string, boolean> }>('/auth/two-factor/firm').then(setTf).catch(() => setTf(null)), []);
  const load = React.useCallback(() => osApi<Directory>('/people').then((d) => { setDir(d); setError(null); if (d.canManage) loadTf(); }).catch((e) => setError(e.message)), [loadTf]);
  React.useEffect(() => { load(); }, [load]);

  const twoFactor = async (body: Record<string, unknown>, ok: string) => {
    try { await osApi('/auth/two-factor/firm', { method: 'POST', json: body }); toast.success(ok); loadTf(); }
    catch (e: any) { toast.error(e.message); }
  };

  const act = async (p: Person, body: Record<string, unknown>, ok: string) => {
    try {
      const out = await osApi<{ emailed?: boolean }>(`/people/${p.id}`, { method: 'POST', json: body });
      if (body.action === 'reset' && out?.emailed === false) toast.error(`The reset email to ${p.email} could not be sent. Ask your Nyaya Setu contact.`);
      else toast.success(ok);
      load();
    } catch (e: any) { toast.error(e.message); }
  };
  const revoke = async (i: Invite) => {
    try { await osApi(`/people/invite?id=${i.id}`, { method: 'DELETE' }); toast.success('Link revoked'); load(); }
    catch (e: any) { toast.error(e.message); }
  };

  if (error) return <p role="alert" className="rounded-xl border border-blocked/30 bg-blocked-soft px-4 py-3 text-[13px] text-blocked">{error}</p>;
  const canManage = !!dir?.canManage;
  const active = dir?.users.filter((u) => !u.disabled).length ?? 0;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-[13.5px] text-muted-foreground nums">{dir ? `${active} active${dir.seats ? ` of ${dir.seats} seats` : ''}${dir.users.length > active ? ` · ${dir.users.length - active} deactivated` : ''}${dir.plan ? ` · ${dir.plan} plan` : ''}` : ' '}</p>
        {dir && (canManage
          ? <p className="text-xs text-muted-foreground">To add someone, ask your Nyaya Setu contact.</p>
          : <span title="You cannot change roles or issue links"><Pill tone="muted" icon={<Lock className="size-3" />}>View only</Pill></span>)}
      </div>

      {canManage && tf && (() => {
        const iAmAdmin = dir?.users.find((x) => x.id === dir.me)?.role === 'admin';
        const on = dir?.users.filter((u) => !u.disabled && tf.people[u.id]).length ?? 0;
        return (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[14px] font-medium">Two-step sign-in {tf.required ? <Pill tone="ok">Required</Pill> : <Pill tone="muted">Optional</Pill>}</p>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground nums">{on} of {active} people use an authenticator app.{tf.required ? ' Others set it up at their next sign-in.' : ''}</p>
            </div>
            {iAmAdmin && (tf.required
              ? <button type="button" onClick={() => { if (window.confirm('Stop requiring two-step sign-in? People can then turn it off.')) twoFactor({ action: 'require', on: false }, 'Two-step sign-in is now optional'); }} className="rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">Make optional</button>
              : <button type="button" onClick={() => { if (window.confirm('Require two-step sign-in for everyone? People without it set it up at their next sign-in.')) twoFactor({ action: 'require', on: true }, 'Two-step sign-in is now required'); }} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90">Require for everyone</button>)}
          </section>
        );
      })()}

      {canManage && !!dir?.invites.length && (
        <section>
          <SectionTitle>Open links</SectionTitle>
          <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
            {dir.invites.map((i) => (
              <li key={i.id} className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-[13px]">
                <Link2 className="size-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] truncate sm:basis-auto"><span className="font-medium">{i.name || i.email}</span> <span className="text-muted-foreground">{i.email}</span></span>
                <Pill tone={i.kind === 'reset' ? 'muted' : 'primary'}>{i.kind === 'reset' ? 'Password reset' : ROLE_LABEL[i.role as Role] || i.role}</Pill>
                <span className="text-xs text-muted-foreground">Expires {relTime(i.expires)}{i.invitedBy ? ` · by ${i.invitedBy}` : ''}</span>
                <button onClick={() => revoke(i)} className={cn('rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground transition-[opacity,background-color,color] hover:bg-blocked-soft hover:text-blocked', REVEAL)}>Revoke</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!dir ? <TableSkeleton rows={6} /> : (
        <div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[760px] text-[13.5px]">
              <thead>
                <tr className="border-b text-left text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground">
                  <th className="px-5 pt-3 pb-2.5 font-medium">Person</th><th className="px-5 pt-3 pb-2.5 font-medium">Role</th><th className="px-5 pt-3 pb-2.5 font-medium">On {terms().matters}</th><th className="px-5 pt-3 pb-2.5 font-medium">Walled from</th>{canManage && <th className="w-12 px-2 pt-3 pb-2.5" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {dir.users.map((u) => {
                  const on = matters.filter((m) => (m.team || []).includes(u.id));
                  const walled = matters.filter((m) => (m.walled_users || []).includes(u.id));
                  const me = u.id === dir.me;
                  const iAmAdmin = dir.users.find((x) => x.id === dir.me)?.role === 'admin';
                  const editable = canManage && !me && (iAmAdmin || u.role !== 'admin');
                  return (
                    <tr key={u.id} className={cn('group align-top', u.disabled && 'bg-foreground/[0.02]')}>
                      <td className="px-5 py-3.5">
                        <div className={cn('flex items-center gap-3', u.disabled && 'opacity-60')}>
                          <Avatar name={u.name} initials={u.initials} className="size-8 text-[11px]" />
                          <div className="min-w-0">
                            <p className="font-medium">{u.name}{me && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}</p>
                            <p className="text-xs text-muted-foreground">{u.email}{tf?.people[u.id] ? ' · Two-step on' : ''}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {u.disabled ? <Pill tone="blocked">Deactivated</Pill> : editable && iAmAdmin ? (
                          <select value={u.role} onChange={(e) => act(u, { action: 'role', role: e.target.value }, `${u.name} is now ${ROLE_LABEL[e.target.value as Role]}`)} aria-label={`Role for ${u.name}`}
                            className="-ml-2 h-8 rounded-md border border-transparent bg-transparent px-1.5 text-[13px] outline-none transition-colors hover:border-border hover:bg-card focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20">
                            {ROLES.filter((r) => iAmAdmin || r !== 'admin').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                          </select>
                        ) : <Pill tone={u.role === 'partner' ? 'primary' : u.role === 'admin' ? 'run' : 'muted'}>{ROLE_LABEL[u.role] || u.role}</Pill>}
                      </td>
                      <td className="px-5 py-3.5">
                        {loading ? <span className="text-muted-foreground">…</span> : on.length ? (
                          <ul className="space-y-1">{on.map((m) => <li key={m.id}><Link href={`/matters/${m.id}`} className="hover:underline">{m.name}</Link> <span className="font-mono text-xs text-muted-foreground">{m.number}</span></li>)}</ul>
                        ) : <span className="text-muted-foreground/50">–</span>}
                      </td>
                      <td className="px-5 py-3.5">
                        {walled.length ? (
                          <ul className="space-y-1">{walled.map((m) => <li key={m.id} className="inline-flex items-center gap-1.5 text-blocked"><Lock className="size-3.5" aria-hidden />{m.name}</li>)}</ul>
                        ) : <span className="text-muted-foreground/50">–</span>}
                      </td>
                      {canManage && (
                        <td className="px-2 py-3 text-right">
                          {editable && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button aria-label={`Actions for ${u.name}`} className={cn('grid size-8 place-items-center rounded-md text-muted-foreground transition-[opacity,background-color,color] hover:bg-muted hover:text-foreground', REVEAL)}><MoreHorizontal className="size-4" /></button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-52">
                                {u.disabled ? (
                                  <DropdownMenuItem disabled>Ask CouncilGPT to reactivate</DropdownMenuItem>
                                ) : (
                                  <>
                                    {iAmAdmin && <DropdownMenuItem onSelect={() => act(u, { action: 'reset' }, `Reset link emailed to ${u.email}`)}>Email a password reset link</DropdownMenuItem>}
                                    {iAmAdmin && tf?.people[u.id] && <DropdownMenuItem onSelect={() => { if (window.confirm(`Reset two-step sign-in for ${u.name}? Use this when they lose their phone. ${tf.required ? 'They set up a new phone at their next sign-in.' : 'They can sign in without a code until they turn it on again.'}`)) twoFactor({ action: 'reset', user: u.id }, `Two-step sign-in reset for ${u.name}`); }}>Reset two-step sign-in</DropdownMenuItem>}
                                    {iAmAdmin && <DropdownMenuSeparator />}
                                    <DropdownMenuItem className="text-blocked focus:text-blocked" onSelect={() => { if (window.confirm(`Deactivate ${u.name}? They are signed out everywhere and cannot sign in.`)) act(u, { action: 'deactivate' }, `${u.name} deactivated`); }}>Deactivate</DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{terms().Matter} columns show only {terms().matters} visible to you. Access comes only from {terms().matter} teams.</p>
        </div>
      )}
    </div>
  );
}
