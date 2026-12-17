'use client';
// Pairing: one 8-character code from CouncilGPT → Settings, exchanged for a
// 60-day add-in token. Email + password is the fallback.
import * as React from 'react';
import { ArrowRight, KeyRound, Mail } from 'lucide-react';
import { Btn, fieldCls, Label, Monogram } from './kit';
import { addinFetch, ApiError, useSession } from './session';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

const fmt = (v: string) => {
  const flat = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return flat.length > 4 ? `${flat.slice(0, 4)}-${flat.slice(4)}` : flat;
};

export function Pairing({ host }: { host: 'word' | 'outlook' }) {
  const { signIn } = useSession();
  const [mode, setMode] = React.useState<'code' | 'password'>('code');
  const [code, setCode] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  // Two-step sign-in: asked for after a right password when the account has it on.
  const [needOtp, setNeedOtp] = React.useState(false);
  const [otp, setOtp] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const codeRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => { if (mode === 'code') codeRef.current?.focus(); }, [mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const json = mode === 'code' ? { code, host } : { email, password, host, ...(needOtp ? { otp } : {}) };
      const r = await addinFetch<{ token: string }>('/exchange', { method: 'POST', json });
      await signIn(r.token);
    } catch (err) {
      if (err instanceof ApiError && err.data?.two_factor && !needOtp) { setNeedOtp(true); setBusy(false); return; }
      if (needOtp) setOtp('');
      setError(err instanceof ApiError ? err.message : 'Could not connect. Try again.');
      setBusy(false);
    }
  }

  const ready = mode === 'code' ? code.replace('-', '').length === 8 : !!email && !!password && (!needOtp || otp.trim().length >= 6);

  return (
    <div className="flex min-h-dvh flex-col px-5 pt-14 pb-8">
      <Monogram className="size-9" />
      <h1 className="mt-5 font-serif text-[26px] leading-[1.15] tracking-[-0.01em] text-balance">
        Connect {host === 'word' ? 'Word' : 'Outlook'} to Nyaya Setu
      </h1>
      <p className="mt-2 text-[13px] text-muted-foreground text-pretty">
        {mode === 'code'
          ? <>In Nyaya Setu, open <span className="text-foreground">Settings</span> and generate an add-in pairing code. It works once, for 10 minutes.</>
          : 'Use your Nyaya Setu sign-in.'}
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        {mode === 'code' ? (
          <div>
            <Label htmlFor="pair-code">Pairing code</Label>
            <input
              id="pair-code" ref={codeRef} value={code} onChange={(e) => { setCode(fmt(e.target.value)); setError(''); }}
              inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false}
              placeholder="XXXX-XXXX" aria-invalid={!!error} aria-describedby={error ? 'pair-err' : undefined}
              className={cn(fieldCls, 'h-12 text-center font-mono text-xl tracking-[0.28em] uppercase placeholder:tracking-[0.28em] placeholder:text-muted-foreground/45')}
            />
          </div>
        ) : (
          <>
            <div>
              <Label htmlFor="pair-email">Email</Label>
              <input id="pair-email" type="email" autoComplete="username" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }} className={cn(fieldCls, 'h-9')} autoFocus />
            </div>
            <div>
              <Label htmlFor="pair-pass">Password</Label>
              <input id="pair-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} className={cn(fieldCls, 'h-9')} />
            </div>
            {needOtp && (
              <div>
                <Label htmlFor="pair-otp">Code from your authenticator app</Label>
                <input
                  id="pair-otp" value={otp} onChange={(e) => { setOtp(e.target.value.slice(0, 20)); setError(''); }} autoFocus
                  inputMode="text" autoComplete="one-time-code" spellCheck={false} placeholder="000000"
                  className={cn(fieldCls, 'h-10 text-center font-mono text-lg tracking-[0.3em]')}
                />
                <p className="mt-1.5 text-[11px] text-muted-foreground">Lost your phone? Enter a recovery code instead.</p>
              </div>
            )}
          </>
        )}
        {error && <p id="pair-err" role="alert" className="text-[13px] text-blocked">{error}</p>}
        <Btn tone="primary" type="submit" disabled={!ready || busy} className="h-9 w-full">
          {busy ? 'Connecting…' : <>Connect <ArrowRight /></>}
        </Btn>
      </form>

      <button
        type="button" onClick={() => { setMode(mode === 'code' ? 'password' : 'code'); setError(''); setNeedOtp(false); setOtp(''); }}
        className="mt-4 inline-flex items-center justify-center gap-1.5 self-center rounded text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/45"
      >
        {mode === 'code' ? <><Mail className="size-3.5" /> Sign in with email & password</> : <><KeyRound className="size-3.5" /> Use a pairing code</>}
      </button>

      <p className="mt-auto pt-10 text-[11px] leading-relaxed text-muted-foreground">
        The add-in acts as you: same {terms().matters}, ethical walls and client AI policy as Nyaya Setu. Every call is logged to the audit trail. Sign out any time from the account menu or Settings.
      </p>
    </div>
  );
}
