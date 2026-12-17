'use client';
// /invite/:code: accept an invitation (create the account) or use a reset link
// (set a new password). Then sign in and land on Today.
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { signInOrContinue } from '@/lib/os/sign-in';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AccountFrame, FieldRow } from '../../setup/frame';

type LinkInfo = { kind: 'invite' | 'reset'; email: string; name: string; role: string; firm: string };
const ROLE: Record<string, string> = { partner: 'partner', associate: 'associate', paralegal: 'paralegal', knowledge: 'knowledge lawyer', admin: 'administrator' };

export default function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = React.use(params);
  const router = useRouter();
  const [info, setInfo] = React.useState<LinkInfo | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'invalid'>('loading');
  const [name, setName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Nyaya Setu firm instances sign in with an emailed code first: the password is optional.
  const [codeFirst, setCodeFirst] = React.useState(false);
  const [withPassword, setWithPassword] = React.useState(false);

  React.useEffect(() => {
    fetch(`/api/os/people/redeem?code=${encodeURIComponent(code)}`)
      .then(async (r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((d: LinkInfo) => { setInfo(d); setName(d.name || ''); setState('ready'); })
      .catch(() => setState('invalid'));
    fetch('/api/os/auth/methods').then((r) => r.json()).then((m: { codeFirst?: boolean }) => setCodeFirst(m?.codeFirst === true)).catch(() => {});
  }, [code]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const askPassword = !codeFirst || withPassword || info?.kind !== 'invite';
    if (askPassword && password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/os/people/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(askPassword ? { code, name, password } : { code, name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || 'Could not finish setting up your account.');
      pb().authStore.clear();
      // Joined without a password: straight to the code we email now.
      if (!askPassword) { router.replace(`/login?email=${encodeURIComponent(d.email)}&send=1&next=/today`); return; }
      // Two-step sign-in (when the firm requires it) continues on /login.
      if (await signInOrContinue(d.email, password, '/today')) router.replace('/today');
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (state === 'loading') {
    return <AccountFrame title=" "><div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />)}</div></AccountFrame>;
  }
  if (state === 'invalid' || !info) {
    return (
      <AccountFrame title="Link expired" sub="This link was already used or has expired. Ask your firm admin for a new one.">
        <Button asChild variant="outline" className="w-full"><Link href="/login">Go to sign in</Link></Button>
      </AccountFrame>
    );
  }

  const invite = info.kind === 'invite';
  return (
    <AccountFrame
      title={invite ? `Join ${info.firm}` : 'Set a new password'}
      sub={invite ? <>You’re invited as {/^[aeiou]/i.test(ROLE[info.role] || '') ? 'an' : 'a'} {ROLE[info.role] || info.role}.</> : info.firm}>
      <form onSubmit={submit} className="space-y-4">
        <FieldRow id="email" label="Email"><Input id="email" value={info.email} readOnly className="bg-muted/40 text-muted-foreground" /></FieldRow>
        <FieldRow id="name" label="Full name"><Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></FieldRow>
        {codeFirst && invite && !withPassword && (
          <p className="text-[13px] leading-6 text-muted-foreground">
            Each time you sign in, we email you a 6-digit code.{' '}
            <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setWithPassword(true)}>Also set a password</button>
          </p>
        )}
        {(!codeFirst || !invite || withPassword) && <>
        <FieldRow id="password" label="Password" hint="At least 10 characters">
          <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={10} required autoFocus />
        </FieldRow>
        <FieldRow id="confirm" label="Confirm password">
          <Input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={10} required />
        </FieldRow>
        </>}
        {error && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{error}</p>}
        <Button type="submit" className="h-10 w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{invite ? (codeFirst && !withPassword ? 'Join and sign in' : 'Create account') : 'Save password'}</Button>
      </form>
    </AccountFrame>
  );
}
