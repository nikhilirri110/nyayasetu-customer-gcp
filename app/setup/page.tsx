'use client';
// /setup: first run: create the firm and its first admin. Closed once a firm exists.
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { signInOrContinue } from '@/lib/os/sign-in';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AccountFrame, FieldRow } from './frame';

export default function SetupPage() {
  const router = useRouter();
  const [state, setState] = React.useState<{ open: boolean; firm: string | null; country?: string } | null>(null);
  const [form, setForm] = React.useState({ firm: '', name: '', email: '', password: '' });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  React.useEffect(() => {
    fetch('/api/os/people/setup').then((r) => r.json()).then(setState).catch(() => setState({ open: false, firm: null }));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/os/people/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || 'Setup failed.');
      pb().authStore.clear();
      if (await signInOrContinue(d.email, form.password, '/admin#people')) router.replace('/admin#people');
    } catch (err: any) { setError(err.message); setBusy(false); }
  };

  if (!state) return <AccountFrame title=" "><div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />)}</div></AccountFrame>;

  if (!state.open) {
    return (
      <AccountFrame title="Already set up" sub={state.firm ? `${state.firm} is ready. Admins invite lawyers from Admin → People.` : 'This workspace is ready.'}>
        <Button asChild className="w-full"><Link href="/login">Sign in</Link></Button>
      </AccountFrame>
    );
  }

  return (
    <AccountFrame title="Set up your firm" sub="Create the firm and its first admin.">
      <form onSubmit={submit} className="space-y-4">
        <FieldRow id="firm" label="Firm name"><Input id="firm" value={form.firm} onChange={set('firm')} required autoFocus /></FieldRow>
        {/* The region is the deployment's (COUNTRY_CODE), not a choice here. */}
        {state.country && <p className="text-xs text-muted-foreground">Data region: {state.country}</p>}
        <div className="h-px bg-border" />
        <FieldRow id="name" label="Your name"><Input id="name" value={form.name} onChange={set('name')} autoComplete="name" required /></FieldRow>
        <FieldRow id="email" label="Work email"><Input id="email" type="email" value={form.email} onChange={set('email')} autoComplete="username" required /></FieldRow>
        <FieldRow id="password" label="Password" hint="At least 10 characters">
          <Input id="password" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" minLength={10} required />
        </FieldRow>
        {error && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{error}</p>}
        <Button type="submit" className="h-10 w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create firm</Button>
      </form>
    </AccountFrame>
  );
}
