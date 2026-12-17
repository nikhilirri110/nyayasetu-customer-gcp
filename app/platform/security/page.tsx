'use client';
// Super admin security: move two-step verification to a new phone.
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel } from '@/components/os/ui';
import { Input } from '@/components/ui/input';
import { osApi } from '@/lib/os/pb';
import { keepSession } from '@/lib/os/sign-in';
import { platformApi, setPlatformSession } from '@/components/os/platform/api';

export default function SecurityPage() {
  const [busy, setBusy] = React.useState(false);
  const reset = async () => {
    if (!window.confirm('Set up two-step verification again? Your current authenticator entry and recovery codes stop working, and you scan a new code straight away.')) return;
    setBusy(true);
    try {
      await platformApi('/session', { method: 'POST', json: { action: 'reset' } });
      setPlatformSession('');
      window.location.reload();
    } catch (e: any) { toast.error(e?.message || 'Could not reset'); setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Security" meta="The super admin account signs in with a password and a code from an authenticator app." />
      <Panel className="space-y-3 p-5">
        <p className="text-[14px] font-medium">New phone or lost recovery codes</p>
        <p className="max-w-xl text-[13px] text-muted-foreground">Set up the authenticator again: you get a new QR code and new recovery codes. The old ones stop working.</p>
        <Button size="sm" variant="outline" onClick={reset} disabled={busy}>Set up again</Button>
      </Panel>
      <PasswordPanel />
    </div>
  );
}

function PasswordPanel() {
  const [current, setCurrent] = React.useState('');
  const [next, setNext] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await osApi<{ token?: string; record?: any }>('/tokens/profile', { method: 'POST', json: { current_password: current, new_password: next } });
      // A new password ends existing sessions: the server hands back a new one.
      if (r.token) keepSession({ token: r.token, record: r.record });
      setCurrent(''); setNext('');
      toast.success('Password changed');
    } catch (err: any) { toast.error(err?.message || 'Could not change the password'); } finally { setBusy(false); }
  };
  return (
    <Panel className="p-5">
      <p className="text-[14px] font-medium">Change password</p>
      <form onSubmit={submit} className="mt-3 grid max-w-xl gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="space-y-1.5"><span className="text-[13px] font-medium">Current password</span><Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required className="h-9" /></label>
        <label className="space-y-1.5"><span className="text-[13px] font-medium">New password</span><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={12} required className="h-9" /></label>
        <Button type="submit" size="sm" disabled={busy || next.length < 12}>Change</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">At least 12 characters. A long passphrase is best.</p>
    </Panel>
  );
}
