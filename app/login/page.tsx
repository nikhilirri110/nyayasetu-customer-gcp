'use client';
// Sign in to Nyaya Setu. By default a 6-digit code is emailed (PocketBase
// OTP), so nobody has to remember a password. "Sign in with password instead"
// keeps the password way in; the choice is remembered on this browser.
// Both go through /api/os/auth/login. When two-step sign-in applies, the page
// then asks for the authenticator code, or walks a first-time setup when the
// firm requires it, before any session reaches this browser.
// One-click demo accounts appear only when NEXT_PUBLIC_DEMO_MODE=1.
import * as React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Loader2, Fingerprint, Scale, Lock } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { authApi, isPending, keepSession, signInWithEmailCode, signInWithPassword, takePending, type LoginReply, type Pending } from '@/lib/os/sign-in';
import { CodeStep, RecoveryCodes, SetupStep } from '@/components/os/auth/two-factor-steps';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar } from '@/components/os/ui';
import { DEMO_USERS, DEMO_PASSWORD } from '@/components/os/shell/shell-data';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { NyayaSetuLogo } from '@/components/brand';

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';
const MODE_KEY = 'cgpt.login.mode';
type Mode = 'code' | 'password';

export default function LoginPage() {
  return (
    <React.Suspense fallback={null}>
      <Login />
    </React.Suspense>
  );
}

/** The platform owner belongs to no firm: their home is the super admin area. */
function homeFor(record: any, next: string) {
  return record?.platform_admin && !record?.firm ? '/platform' : next;
}

function Login() {
  const router = useRouter();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mode, setMode] = React.useState<Mode>('code');
  const [otpId, setOtpId] = React.useState<string | null>(null);
  const [code, setCode] = React.useState('');
  const [sentAt, setSentAt] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [next, setNext] = React.useState('/today');
  // The second step, once the password or email code was right.
  const [second, setSecond] = React.useState<Pending | null>(null);
  const [newCodes, setNewCodes] = React.useState<{ codes: string[]; record: any } | null>(null);
  const [autoSend, setAutoSend] = React.useState(false);

  React.useEffect(() => {
    const n = new URLSearchParams(window.location.search).get('next');
    const safe = n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/login') ? n : '/today';
    setNext(safe);
    const handed = takePending();
    if (handed) { setSecond(handed); setEmail(handed.email); }
    else if (pb().authStore.isValid) router.replace(homeFor(pb().authStore.record, safe));
    // The emailed code comes first (Nyaya Setu); the password stays one click away.
    try { if (localStorage.getItem(MODE_KEY) === 'password') setMode('password'); } catch { /* storage blocked */ }
    // From an accepted invitation: /login?email=…&send=1 sends the code at once.
    const q = new URLSearchParams(window.location.search);
    const handedEmail = q.get('email');
    if (!handed && handedEmail && /^[^\s@]+@[^\s@]+$/.test(handedEmail)) { setEmail(handedEmail); if (q.get('send') === '1') setAutoSend(true); }
  }, [router]);

  const switchMode = (m: Mode) => {
    setMode(m); setError(null); setOtpId(null); setCode('');
    try { localStorage.setItem(MODE_KEY, m); } catch { /* storage blocked */ }
  };

  React.useEffect(() => {
    if (!autoSend || !email) return;
    setAutoSend(false);
    void sendCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend, email]);

  const sendCode = async () => {
    setBusy('send'); setError(null);
    try {
      const r = await pb().collection('users').requestOTP(email.trim());
      setOtpId(r.otpId); setCode(''); setSentAt(Date.now());
    } catch (e: any) {
      setError(e?.status === 429 ? e.message : e?.status === 400 ? 'Enter a valid email address.' : (e?.message || 'Cannot reach the firm server.'));
    }
    setBusy(null);
  };

  /** A right first step: signed in, or on to the second step. */
  const landed = (r: LoginReply) => {
    if (isPending(r)) { setSecond(r); setBusy(null); return; }
    router.replace(homeFor(keepSession(r), next));
  };

  const verify = async (value: string) => {
    if (!otpId || value.length !== 6) return;
    setBusy('verify'); setError(null);
    try {
      landed(await signInWithEmailCode(otpId, value));
    } catch (e: any) {
      // After several wrong codes the account's codes are blocked for a while.
      if (e?.status === 429) setOtpId(null);
      setError(e?.message || 'Cannot reach the firm server.');
      setCode(''); setBusy(null);
    }
  };

  const signIn = async (id: string, pw: string, key: string) => {
    setBusy(key); setError(null);
    try {
      landed(await signInWithPassword(id, pw));
    } catch (e: any) {
      setError(e?.message || 'Cannot reach the firm server.');
      setBusy(null);
    }
  };

  const pendingTicket = second?.pending || '';
  const startSetup = React.useCallback(() => authApi<{ secret: string; qr: string }>({ action: 'setup', pending: pendingTicket }), [pendingTicket]);

  const startOver = () => { setSecond(null); setNewCodes(null); setOtpId(null); setCode(''); setPassword(''); setError(null); };

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Editorial panel. Equal rows above and below hold the statement on the
          column's exact centre line, the same line the sign-in column centres on. */}
      <aside className="relative hidden grid-rows-[1fr_auto_1fr] overflow-hidden border-r bg-paper px-12 py-10 lg:grid">
        <Link href="/" className="self-start justify-self-start rounded-md">
          <NyayaSetuLogo tone="ink" by className="text-[24px]" />
        </Link>
        <div className="max-w-[460px] py-10">
          <p className="font-serif text-[44px] leading-[1.08] tracking-[-0.02em] text-foreground">
            Give Nyaya Setu the objective.<br /><span className="italic text-primary">Keep the judgment.</span>
          </p>
          <ul className="mt-10 space-y-5 text-[14px] leading-6 text-muted-foreground">
            <TrustLine icon={<Fingerprint className="size-4" />} title="Every conclusion carries its evidence." />
            <TrustLine icon={<Scale className="size-4" />} title="Lawyers make the judgment calls." />
            <TrustLine icon={<Lock className="size-4" />} title="Nothing leaves the firm without approval." />
          </ul>
        </div>
        <p className="self-end text-xs text-muted-foreground">Private deployment · each firm&apos;s data is kept apart</p>
      </aside>

      {/* Sign in: centred on the same line as the statement, with the same outer padding. */}
      <main className="flex items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
        <div className="w-full max-w-[400px]">
          <Link href="/" className="mb-10 inline-flex rounded-md lg:hidden">
            <NyayaSetuLogo tone="ink" by className="text-[21px]" />
          </Link>
          <p className="mb-8 font-serif text-[26px] leading-tight italic text-foreground lg:hidden">Give Nyaya Setu the objective. Keep the judgment.</p>

          <h1 className="font-serif text-[28px] leading-[1.15] tracking-[-0.015em]">
            {!second ? 'Sign in' : second.step === 'code' ? 'Two-step sign-in' : newCodes ? 'Save your recovery codes' : 'Set up two-step sign-in'}
          </h1>

          {second && (
            <div className="mt-8 space-y-4">
              {second.step === 'code' && (
                <CodeStep
                  submit={async (p) => {
                    const r = await authApi<{ token: string; record: any; recovery_left?: number; platform_session?: string }>({ action: 'verify', pending: second.pending, ...p });
                    if (r.recovery_left !== undefined) toast.message(`${r.recovery_left} recovery codes left. Make new ones in Settings.`);
                    router.replace(homeFor(keepSession(r), next));
                  }}
                />
              )}
              {second.step === 'setup' && !newCodes && (
                <>
                  <p className="text-sm leading-6 text-muted-foreground">Your firm asks for a code from your phone each time you sign in. This takes a minute.</p>
                  <SetupStep
                    start={startSetup}
                    confirm={async (c) => {
                      const r = await authApi<{ token: string; record: any; recovery_codes: string[] }>({ action: 'setup-confirm', pending: second.pending, code: c });
                      setNewCodes({ codes: r.recovery_codes, record: keepSession(r) });
                      return r.recovery_codes;
                    }}
                    onCodes={() => {}}
                  />
                </>
              )}
              {newCodes && <RecoveryCodes codes={newCodes.codes} onDone={() => router.replace(homeFor(newCodes.record, next))} />}
              {!newCodes && <SwitchLine onClick={startOver}>Use a different account</SwitchLine>}
            </div>
          )}

          {!second && mode === 'code' && !otpId && (
            <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="username" placeholder="name@firm.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              {error && <ErrorLine text={error} />}
              <Button type="submit" className="h-10 w-full" disabled={!!busy}>
                {busy === 'send' ? <Loader2 className="animate-spin" /> : null}
                Email me a code
              </Button>
              <SwitchLine onClick={() => switchMode('password')}>Sign in with password instead</SwitchLine>
            </form>
          )}

          {!second && mode === 'code' && otpId && (
            <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); verify(code); }}>
              <p className="text-sm leading-6 text-muted-foreground">
                We sent a 6-digit code to <span className="font-medium text-foreground">{email.trim()}</span>. It expires in 10 minutes.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="code">Code</Label>
                <Input
                  id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" autoFocus required
                  className="h-12 text-center font-mono text-[22px] tracking-[0.5em]"
                  value={code}
                  onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) verify(v); }}
                />
              </div>
              {error && <ErrorLine text={error} />}
              <Button type="submit" className="h-10 w-full" disabled={!!busy || code.length !== 6}>
                {busy === 'verify' ? <Loader2 className="animate-spin" /> : null}
                Sign in
              </Button>
              <div className="flex items-center justify-between text-[13px]">
                <button type="button" onClick={() => { setOtpId(null); setCode(''); setError(null); }} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Use a different email
                </button>
                <ResendButton sentAt={sentAt} busy={!!busy} onResend={sendCode} />
              </div>
              <SwitchLine onClick={() => switchMode('password')}>Sign in with password instead</SwitchLine>
            </form>
          )}

          {!second && mode === 'password' && (
            <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); signIn(email, password, 'form'); }}>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="username" placeholder="name@firm.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              {error && <ErrorLine text={error} />}
              <Button type="submit" className="h-10 w-full" disabled={!!busy}>
                {busy === 'form' ? <Loader2 className="animate-spin" /> : null}
                Continue
              </Button>
              <SwitchLine onClick={() => switchMode('code')}>Email me a code instead</SwitchLine>
            </form>
          )}

          {DEMO_MODE && !second && <div className="mt-10">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Demo accounts</span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="mt-3 overflow-hidden rounded-xl border bg-card">
              {DEMO_USERS.map((d, i) => (
                <button
                  key={d.email}
                  onClick={() => signIn(d.email, DEMO_PASSWORD, d.email)}
                  disabled={!!busy}
                  className={cn('group flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/50 disabled:opacity-60', i > 0 && 'border-t')}
                >
                  <Avatar initials={d.initials} className="size-8 text-[11px] ring-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{d.name} <span className="font-normal text-muted-foreground">· {d.label}</span></span>
                    <span className="block truncate text-xs text-muted-foreground">{d.note}</span>
                  </span>
                  {busy === d.email
                    ? <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    : <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />}
                </button>
              ))}
            </div>
          </div>}
        </div>
      </main>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{text}</p>;
}

function SwitchLine({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <p className="pt-1 text-center text-[13px]">
      <button type="button" onClick={onClick} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{children}</button>
    </p>
  );
}

/** "Send a new code", available 30 seconds after the last one. */
function ResendButton({ sentAt, busy, onResend }: { sentAt: number; busy: boolean; onResend: () => void }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const wait = Math.max(0, 30 - Math.floor((now - sentAt) / 1000));
  return (
    <button type="button" disabled={busy || wait > 0} onClick={onResend} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-60 disabled:hover:no-underline">
      {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
    </button>
  );
}

function TrustLine({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <li className="flex items-center gap-3.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-full border bg-surface text-primary">{icon}</span>
      <span className="font-medium text-foreground">{title}</span>
    </li>
  );
}
