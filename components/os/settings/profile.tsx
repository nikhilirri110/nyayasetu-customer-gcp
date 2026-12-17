'use client';
// Settings → Profile: name, title, password.
import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { pb, osApi } from '@/lib/os/pb';
import { keepSession, signInOrContinue } from '@/lib/os/sign-in';
import type { UserRecord } from '@/lib/os/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar } from '@/components/os/ui';

const ROLE_LABEL: Record<string, string> = { partner: 'Partner', associate: 'Associate', paralegal: 'Paralegal', knowledge: 'Knowledge', admin: 'Admin' };

export function ProfileSection({ user }: { user: UserRecord | null }) {
  const [name, setName] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { if (user) { setName(user.name || ''); setTitle(user.title || ''); } }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-10 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-10 w-full animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  const dirty = name.trim() !== (user.name || '') || title.trim() !== (user.title || '');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    setSaving(true);
    try {
      await osApi('/tokens/profile', { method: 'POST', json: { name: name.trim(), title: title.trim() } });
      await pb().collection('users').authRefresh();
      toast.success('Profile saved');
    } catch (err: any) {
      toast.error(err?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center gap-3.5">
        <Avatar name={name || user.name} initials={user.initials} className="size-11 text-[14px] ring-0" />
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium">{user.email}</p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{ROLE_LABEL[user.role] || user.role}{user.office ? ` · ${user.office}` : ''}</p>
        </div>
      </div>

      <form onSubmit={save} className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pf-name">Name</Label>
          <Input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pf-title">Title</Label>
          <Input id="pf-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="organization-title" maxLength={160} placeholder="Partner, Corporate / M&A" />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" disabled={!dirty || saving || name.trim().length < 2}>
            {saving && <Loader2 className="animate-spin" />}Save
          </Button>
        </div>
      </form>

      <PasswordForm email={user.email} />
    </div>
  );
}

function PasswordForm({ email }: { email: string }) {
  const [open, setOpen] = React.useState(false);
  const [current, setCurrent] = React.useState('');
  const [next, setNext] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const reset = () => { setOpen(false); setCurrent(''); setNext(''); setError(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await osApi<{ token?: string; record?: any }>('/tokens/profile', { method: 'POST', json: { current_password: current, new_password: next } });
      // Changing the password ends existing sessions; the server hands back a new one.
      if (r.token) keepSession({ token: r.token, record: r.record });
      else await signInOrContinue(email, next, '/settings');
      toast.success('Password changed');
      reset();
    } catch (err: any) {
      setError(err?.message || 'Could not change password');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
        <div>
          <p className="text-[14px] font-medium">Password</p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Changing it signs you out elsewhere.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Change</Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">Current password</Label>
          <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-new">New password</Label>
          <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} aria-describedby="pw-hint" />
          <p id="pw-hint" className="text-xs text-muted-foreground">At least 10 characters.</p>
        </div>
      </div>
      {error && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !current || next.length < 10}>{busy && <Loader2 className="animate-spin" />}Change password</Button>
        <Button type="button" variant="ghost" size="sm" onClick={reset}>Cancel</Button>
      </div>
    </form>
  );
}
