'use client';
// /oauth/authorize — OAuth 2.1 consent for ChatGPT, Claude.ai and other MCP
// connectors. Signs the lawyer in inline if needed, shows exactly what the app
// may do, and returns to the app with a one-time code (PKCE S256 required).
import * as React from 'react';
import Link from 'next/link';
import { Check, Loader2, Lock, AlertTriangle } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { signInOrContinue } from '@/lib/os/sign-in';
import type { UserRecord } from '@/lib/os/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { NyayaSetuMark } from '@/components/brand';
import { terms } from '@/lib/os/country';

type ClientInfo = { client_name: string; client_uri: string | null; redirect_host: string; scopes: { id: string; label: string }[] };
type Phase = 'loading' | 'error' | 'signin' | 'consent' | 'leaving';

export default function AuthorizePage() {
  const [params, setParams] = React.useState<URLSearchParams | null>(null);
  const [info, setInfo] = React.useState<ClientInfo | null>(null);
  const [phase, setPhase] = React.useState<Phase>('loading');
  const [error, setError] = React.useState<string | null>(null);
  const [user, setUser] = React.useState<UserRecord | null>(null);
  const [busy, setBusy] = React.useState<'approve' | 'deny' | null>(null);

  React.useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setParams(p);
    (async () => {
      try {
        const q = new URLSearchParams({ client_id: p.get('client_id') || '', redirect_uri: p.get('redirect_uri') || '', scope: p.get('scope') || '' });
        const res = await fetch(`/api/oauth/authorize?${q}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'This connection request is not valid.');
        setInfo(data);
        const signedIn = pb().authStore.isValid;
        if (signedIn) {
          try { await pb().collection('users').authRefresh(); } catch { pb().authStore.clear(); }
        }
        setUser(pb().authStore.isValid ? (pb().authStore.record as unknown as UserRecord) : null);
        setPhase(pb().authStore.isValid ? 'consent' : 'signin');
      } catch (e: any) {
        setError(e?.message || 'This connection request is not valid.');
        setPhase('error');
      }
    })();
  }, []);

  const decide = async (decision: 'approve' | 'deny') => {
    if (!params) return;
    setBusy(decision);
    try {
      const body = Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource']
        .map((k) => [k, params.get(k) ?? undefined]).filter(([, v]) => v !== undefined));
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pb().authStore.token}` },
        body: JSON.stringify({ ...body, decision }),
      });
      const data = await res.json();
      if (res.status === 401) { pb().authStore.clear(); setUser(null); setPhase('signin'); setBusy(null); return; }
      if (!res.ok || !data.redirect) throw new Error(data?.error || 'Could not complete the connection.');
      setPhase('leaving');
      window.location.replace(data.redirect);
    } catch (e: any) {
      setError(e?.message || 'Could not complete the connection.');
      setPhase('error');
      setBusy(null);
    }
  };

  const signOut = () => { pb().authStore.clear(); setUser(null); setPhase('signin'); };

  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[420px]">
        <Link href="/" className="mx-auto mb-8 flex w-fit items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
          <NyayaSetuMark className="size-7 text-ink" />
          <span className="font-serif text-[19px] leading-none tracking-[-0.01em]">Nyaya Setu</span>
        </Link>

        <main className="rounded-2xl border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_-12px_rgba(0,0,0,0.10)]">
          {phase === 'loading' && <LoadingCard />}
          {phase === 'error' && (
            <div className="px-6 py-8 text-center sm:px-8">
              <span className="mx-auto grid size-10 place-items-center rounded-full bg-blocked-soft text-blocked"><AlertTriangle className="size-5" /></span>
              <h1 className="mt-4 text-lg font-semibold tracking-tight">Can’t connect</h1>
              <p className="mx-auto mt-2 max-w-[32ch] text-sm leading-6 text-muted-foreground">{error}</p>
              <p className="mt-6 text-xs text-muted-foreground">Nothing was shared. Close this window and try again from the app.</p>
            </div>
          )}
          {info && (phase === 'signin' || phase === 'consent' || phase === 'leaving') && (
            <>
              <div className="px-6 pb-5 pt-7 sm:px-8">
                <Handshake name={info.client_name} />
                <h1 className="mt-5 text-balance text-center font-serif text-[23px] leading-[1.2] tracking-[-0.01em]">
                  {info.client_name} wants to access your Nyaya Setu {terms().matters}
                </h1>
              </div>

              {phase === 'signin' ? (
                <SignIn onDone={(u) => { setUser(u); setPhase('consent'); }} />
              ) : (
                <>
                  {user && (
                    <div className="mx-6 flex items-center gap-3 rounded-xl bg-foreground/[0.035] px-3 py-2.5 sm:mx-8">
                      <Avatar name={user.name} initials={user.initials} className="size-8 text-[11px] ring-0" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium leading-tight">{user.name}</p>
                        <p className="truncate text-xs leading-tight text-muted-foreground">{user.email}</p>
                      </div>
                      <button onClick={signOut} disabled={!!busy || phase === 'leaving'} className="shrink-0 rounded text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50">Not you?</button>
                    </div>
                  )}

                  <ul className="space-y-2.5 px-6 pt-5 sm:px-8" aria-label="Permissions">
                    {info.scopes.map((s) => (
                      <li key={s.id} className="flex gap-2.5 text-[13.5px] leading-5">
                        <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                        <span>{s.label}</span>
                      </li>
                    ))}
                    <li className="flex gap-2.5 text-[13.5px] leading-5 text-muted-foreground">
                      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>It can’t approve plans, resolve judgment calls or send anything. Your walls and audit trail apply.</span>
                    </li>
                  </ul>

                  <div className="mt-6 grid grid-cols-2 gap-2.5 border-t px-6 py-5 sm:px-8">
                    <Button variant="outline" onClick={() => decide('deny')} disabled={!!busy || phase === 'leaving'}>
                      {busy === 'deny' && <Loader2 className="animate-spin" />}Deny
                    </Button>
                    <Button onClick={() => decide('approve')} disabled={!!busy || phase === 'leaving'} autoFocus>
                      {(busy === 'approve' || phase === 'leaving') && <Loader2 className="animate-spin" />}Approve
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </main>

        {info && phase !== 'error' && (
          <p className="mt-4 text-center text-xs text-muted-foreground">
            {phase === 'leaving' ? `Returning to ${info.redirect_host}…` : <>You’ll return to <span className="font-medium text-foreground/80">{info.redirect_host}</span>. Revoke any time in Settings.</>}
          </p>
        )}
      </div>
    </div>
  );
}

function Handshake({ name }: { name: string }) {
  const initial = (name.trim()[0] || '?').toUpperCase();
  return (
    <div className="flex items-center justify-center gap-3" aria-hidden>
      <span className="grid size-11 place-items-center rounded-xl border bg-background text-[17px] font-semibold text-foreground/80">{initial}</span>
      <span className="flex items-center gap-1">
        <span className="h-px w-5 bg-border" />
        <span className="size-1.5 rounded-full bg-primary/70" />
        <span className="h-px w-5 bg-border" />
      </span>
      <NyayaSetuMark className="size-11 text-ink" />
    </div>
  );
}

function LoadingCard() {
  return (
    <div className="space-y-4 px-6 py-8 sm:px-8" aria-busy="true" aria-label="Loading">
      <div className="mx-auto h-11 w-40 animate-pulse rounded-xl bg-muted" />
      <div className="mx-auto h-5 w-64 animate-pulse rounded bg-muted" />
      <div className="mx-auto h-5 w-48 animate-pulse rounded bg-muted" />
      <div className="h-10 animate-pulse rounded-lg bg-muted/70" />
    </div>
  );
}

function SignIn({ onDone }: { onDone: (u: UserRecord) => void }) {
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      // With two-step sign-in this goes to /login for the code, then comes back here.
      const rec = await signInOrContinue(email, password, window.location.pathname + window.location.search);
      if (rec) onDone(rec as UserRecord);
    } catch (err: any) {
      setError(err?.status === 400 ? 'That email and password did not match an account at this firm.' : (err?.message || 'Could not reach the firm server.'));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4 border-t px-6 py-6 sm:px-8">
      <p className="text-[13px] text-muted-foreground">Sign in with your firm account to continue.</p>
      <div className="space-y-1.5">
        <Label htmlFor="oa-email">Email</Label>
        <Input id="oa-email" type="email" autoComplete="username" placeholder="name@firm.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="oa-password">Password</Label>
        <Input id="oa-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {error && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{error}</p>}
      <Button type="submit" className={cn('w-full')} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Continue</Button>
    </form>
  );
}
