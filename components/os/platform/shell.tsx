'use client';
// Super admin area: gate (signed in as the platform owner, then the
// authenticator code) and the page frame. The platform owner belongs to no
// firm and never sees matter content.
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { KeyRound, LayoutDashboard, Loader2, LogOut, Plus, ShieldCheck, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { pb } from '@/lib/os/pb';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { NyayaSetuMark } from '@/components/brand';
import { useCountry } from '@/components/os/country';
import { platformApi, platformSession, setPlatformSession } from './api';

type Gate = 'checking' | 'enroll' | 'verify' | 'ok';

export function PlatformShell({ children, variant = 'platform' }: { children: React.ReactNode; variant?: 'platform' | 'console' }) {
  const home = variant === 'console' ? '/console' : '/platform';
  const router = useRouter();
  const [gate, setGate] = React.useState<Gate>('checking');
  const [email, setEmail] = React.useState('');

  const check = React.useCallback(async () => {
    if (!pb().authStore.isValid) { router.replace(`/login?next=${home}`); return; }
    const rec: any = pb().authStore.record;
    if (!rec?.platform_admin) { router.replace('/today'); return; }
    try {
      const s = await platformApi<{ enrolled: boolean; email: string }>('/session');
      setEmail(s.email);
      if (!s.enrolled) { setGate('enroll'); return; }
      setGate(platformSession() ? 'ok' : 'verify');
    } catch (e: any) {
      if (/sign in|session expired/i.test(e?.message || '')) { pb().authStore.clear(); router.replace(`/login?next=${home}`); return; }
      toast.error(e?.message || 'Could not reach the server');
    }
  }, [router, home]);

  React.useEffect(() => { void check(); }, [check]);
  React.useEffect(() => {
    const on = () => { if (!platformSession()) setGate((g) => (g === 'ok' ? 'verify' : g)); };
    window.addEventListener('cgpt-platform-session', on);
    return () => window.removeEventListener('cgpt-platform-session', on);
  }, []);

  if (gate === 'checking') return <Centered><Loader2 className="size-5 animate-spin text-muted-foreground" /></Centered>;
  if (gate === 'enroll') return <Enroll email={email} onDone={() => setGate('ok')} />;
  if (gate === 'verify') return <Verify email={email} onDone={() => setGate('ok')} />;
  return <Frame email={email} nav={variant === 'console' ? CONSOLE_NAV : NAV} home={home} label={variant === 'console' ? 'Console' : ''}>{children}</Frame>;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-dvh place-items-center bg-background px-4">{children}</div>;
}

function Card({ title, children, email }: { title: string; children: React.ReactNode; email: string }) {
  const signOut = () => { setPlatformSession(''); pb().authStore.clear(); window.location.href = '/login'; };
  return (
    <Centered>
      <div className="w-full max-w-[420px] rounded-2xl border bg-card p-6 sm:p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <NyayaSetuMark className="size-7 text-ink" />
          <span className="font-serif text-[18px] leading-none">Nyaya Setu</span>
          <span className="ml-auto rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Super admin</span>
        </div>
        <h1 className="font-serif text-[24px] leading-tight">{title}</h1>
        <div className="mt-4">{children}</div>
        <div className="mt-6 flex items-center justify-between border-t pt-4 text-[12px] text-muted-foreground">
          <span className="truncate">{email}</span>
          <button onClick={signOut} className="hover:text-foreground">Sign out</button>
        </div>
      </div>
    </Centered>
  );
}

function CodeInput({ value, onChange, onComplete, disabled }: { value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled?: boolean }) {
  return (
    <InputOTP maxLength={6} value={value} onChange={onChange} onComplete={onComplete} disabled={disabled} autoFocus inputMode="numeric" pattern="^[0-9]*$" aria-label="Six-digit code">
      <InputOTPGroup>
        {Array.from({ length: 6 }).map((_, i) => <InputOTPSlot key={i} index={i} className="size-11 text-lg" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

function Verify({ email, onDone }: { email: string; onDone: () => void }) {
  const [code, setCode] = React.useState('');
  const [recovery, setRecovery] = React.useState('');
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (payload: { code?: string; recovery?: string }) => {
    setBusy(true); setError(null);
    try {
      const r = await platformApi<{ session: string; recovery_left?: number }>('/session', { method: 'POST', json: { action: 'verify', ...payload } });
      setPlatformSession(r.session);
      if (r.recovery_left !== undefined) toast.message(`${r.recovery_left} recovery codes left. Set up the authenticator again under Security.`);
      onDone();
    } catch (e: any) {
      setError(e?.message || 'Could not verify');
      setCode('');
    } finally { setBusy(false); }
  };
  return (
    <Card title="Two-step verification" email={email}>
      {!useRecovery ? (
        <>
          <p className="text-[13.5px] text-muted-foreground">Enter the 6-digit code from your authenticator app.</p>
          <div className="mt-4"><CodeInput value={code} onChange={setCode} onComplete={(v) => submit({ code: v })} disabled={busy} /></div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void submit({ recovery }); }} className="space-y-3">
          <p className="text-[13.5px] text-muted-foreground">Enter one of the recovery codes you saved. Each works once.</p>
          <Input value={recovery} onChange={(e) => setRecovery(e.target.value)} placeholder="abcde-fghij" autoFocus className="font-mono" />
          <Button type="submit" size="sm" disabled={busy || recovery.length < 8}>{busy && <Loader2 className="animate-spin" />}Continue</Button>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-blocked">{error}</p>}
      <button onClick={() => { setUseRecovery(!useRecovery); setError(null); }} className="mt-4 text-[12.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
        {useRecovery ? 'Use the authenticator app' : 'Lost your phone? Use a recovery code'}
      </button>
    </Card>
  );
}

function Enroll({ email, onDone }: { email: string; onDone: () => void }) {
  const [setup, setSetup] = React.useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    platformApi<{ secret: string; qr: string }>('/session', { method: 'POST', json: { action: 'enroll' } })
      .then(setSetup).catch((e) => setError(e?.message || 'Could not start the setup'));
  }, []);

  const confirm = async (v: string) => {
    setBusy(true); setError(null);
    try {
      const r = await platformApi<{ session: string; recovery_codes: string[] }>('/session', { method: 'POST', json: { action: 'confirm', code: v } });
      setPlatformSession(r.session);
      setCodes(r.recovery_codes);
    } catch (e: any) {
      setError(e?.message || 'That code is not right');
      setCode('');
    } finally { setBusy(false); }
  };

  if (codes) {
    const copy = async () => { try { await navigator.clipboard.writeText(codes.join('\n')); toast.success('Recovery codes copied'); } catch { toast.error('Copy blocked. Write them down instead.'); } };
    return (
      <Card title="Save your recovery codes" email={email}>
        <p className="text-[13.5px] text-muted-foreground">If you lose your phone, each of these codes gets you in once. They are shown only now. Keep them in a password manager or on paper, away from this computer.</p>
        <ul className="mt-4 grid list-none grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border bg-muted/40 px-4 py-3 font-mono text-[13px]">
          {codes.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <div className="mt-4 flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={copy}><Copy />Copy</Button>
          <label className="ml-auto flex items-center gap-2 text-[13px]"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I saved them</label>
        </div>
        <Button className="mt-4 w-full" disabled={!saved} onClick={onDone}>Continue</Button>
      </Card>
    );
  }

  return (
    <Card title="Set up two-step verification" email={email}>
      <ol className="space-y-1.5 text-[13.5px] text-muted-foreground">
        <li>1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password).</li>
        <li>2. Scan this code, or type the key by hand.</li>
        <li>3. Enter the 6-digit code it shows.</li>
      </ol>
      <div className="mt-4 flex flex-col items-center gap-3">
        {setup ? (
          <>
            {/* SVG produced on our server by the qrcode library from the otpauth link. */}
            <div className="size-44 rounded-lg border bg-white p-2 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: setup.qr }} />
            <code className="select-all break-all rounded bg-muted px-2 py-1 text-center font-mono text-[12px]">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
          </>
        ) : !error ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : null}
      </div>
      <div className="mt-5 flex justify-center"><CodeInput value={code} onChange={setCode} onComplete={confirm} disabled={busy || !setup} /></div>
      {error && <p role="alert" className="mt-3 text-center text-[13px] text-blocked">{error}</p>}
    </Card>
  );
}

const CONSOLE_NAV = [
  { href: '/console', label: 'Firms', icon: LayoutDashboard, exact: true },
  { href: '/console/firms/new', label: 'Onboard a firm', icon: Plus },
  { href: '/console/security', label: 'Security', icon: KeyRound },
];

const NAV = [
  { href: '/platform', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/platform/firms/new', label: 'Onboard a firm', icon: Plus },
  { href: '/platform/security', label: 'Security', icon: KeyRound },
];

function Frame({ email, children, nav, home, label }: { email: string; children: React.ReactNode; nav: typeof NAV; home: string; label: string }) {
  const pathname = usePathname() || '';
  const country = useCountry();
  const signOut = () => { setPlatformSession(''); pb().authStore.clear(); window.location.href = '/login'; };
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          {/* Same brand as the app: the mark and name sweep in the site's flag colours (globals.css). */}
          <Link href={home} data-country={country.code} className="flex items-center gap-2">
            <NyayaSetuMark weight="light" shimmer className="size-5 text-ink" />
            <span className="hidden items-baseline gap-[0.3em] text-[17px] leading-none sm:flex">
              <span className="brand-shimmer font-serif tracking-[-0.01em] text-ink">Nyaya Setu</span>
              {label && <span className="font-normal tracking-[-0.01em] text-muted-foreground">{label}</span>}
            </span>
          </Link>
          <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium"><ShieldCheck className="size-3" />Super admin</span>
          <nav className="ml-2 hidden items-center gap-1 md:flex">
            {nav.map((n) => {
              const on = n.exact ? pathname === n.href : pathname.startsWith(n.href);
              return (
                <Link key={n.href} href={n.href} className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition-colors', on ? 'bg-foreground/[0.06] font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  <n.icon className="size-3.5" />{n.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[200px] truncate text-[12px] text-muted-foreground lg:inline">{email}</span>
            <Button size="sm" variant="ghost" onClick={signOut} aria-label="Sign out"><LogOut /><span className="hidden sm:inline">Sign out</span></Button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
          {nav.map((n) => {
            const on = n.exact ? pathname === n.href : pathname.startsWith(n.href);
            return <Link key={n.href} href={n.href} className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px]', on ? 'bg-foreground/[0.06] font-medium' : 'text-muted-foreground')}><n.icon className="size-3.5" />{n.label}</Link>;
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

