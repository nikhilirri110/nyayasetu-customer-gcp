'use client';
// Two-step sign-in building blocks, shared by the sign-in page and Settings:
// the 6-digit code entry (with the recovery-code way in), authenticator setup
// (QR code plus a key to type), and the one-time list of recovery codes.
import * as React from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { cn } from '@/lib/utils';

export function SixDigits({ value, onChange, onComplete, disabled, autoFocus = true }: { value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <InputOTP maxLength={6} value={value} onChange={onChange} onComplete={onComplete} disabled={disabled} autoFocus={autoFocus} inputMode="numeric" pattern="^[0-9]*$" aria-label="Six-digit code">
      <InputOTPGroup>
        {Array.from({ length: 6 }).map((_, i) => <InputOTPSlot key={i} index={i} className="size-11 text-lg" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

function ErrorLine({ text, className }: { text: string; className?: string }) {
  return <p role="alert" className={cn('rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked', className)}>{text}</p>;
}

/** Enter the authenticator code, or a recovery code. `submit` throws with a message to show. */
export function CodeStep({ submit, intro = 'Enter the 6-digit code from your authenticator app.', submitLabel = 'Continue' }: {
  submit: (p: { code?: string; recovery?: string }) => Promise<void>;
  intro?: string;
  submitLabel?: string;
}) {
  const [code, setCode] = React.useState('');
  const [recovery, setRecovery] = React.useState('');
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = async (p: { code?: string; recovery?: string }) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await submit(p); } catch (e: any) { setError(e?.message || 'That code is not right.'); setCode(''); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {!useRecovery ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) void run({ code }); }}>
          <p className="text-sm leading-6 text-muted-foreground">{intro}</p>
          <SixDigits value={code} onChange={setCode} onComplete={(v) => run({ code: v })} disabled={busy} />
          {error && <ErrorLine text={error} />}
          <Button type="submit" className="h-10 w-full" disabled={busy || code.length !== 6}>
            {busy && <Loader2 className="animate-spin" />}{submitLabel}
          </Button>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run({ recovery }); }}>
          <p className="text-sm leading-6 text-muted-foreground">Enter one of the recovery codes you saved. Each works once.</p>
          <Input value={recovery} onChange={(e) => setRecovery(e.target.value)} placeholder="abcde-fghij" autoFocus autoComplete="off" spellCheck={false} className="font-mono" aria-label="Recovery code" />
          {error && <ErrorLine text={error} />}
          <Button type="submit" className="h-10 w-full" disabled={busy || recovery.trim().length < 10}>
            {busy && <Loader2 className="animate-spin" />}{submitLabel}
          </Button>
        </form>
      )}
      <p className="text-center text-[13px]">
        <button type="button" onClick={() => { setUseRecovery(!useRecovery); setError(null); }} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {useRecovery ? 'Use the authenticator app' : 'Lost your phone? Use a recovery code'}
        </button>
      </p>
    </div>
  );
}

/** Scan, then confirm with a code. `start` makes a new secret; `confirm` returns the recovery codes. */
export function SetupStep({ start, confirm, onCodes }: {
  start: () => Promise<{ secret: string; qr: string }>;
  confirm: (code: string) => Promise<string[]>;
  onCodes: (codes: string[]) => void;
}) {
  const [setup, setSetup] = React.useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    start().then(setSetup).catch((e) => setError(e?.message || 'Could not start the setup.'));
  }, [start]);

  const submit = async (v: string) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { onCodes(await confirm(v)); } catch (e: any) { setError(e?.message || 'That code is not right.'); setCode(''); }
    setBusy(false);
  };

  return (
    <div className="space-y-5">
      <ol className="space-y-1.5 text-sm leading-6 text-muted-foreground">
        <li>1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password).</li>
        <li>2. Scan this code, or type the key.</li>
        <li>3. Enter the 6-digit code it shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-3">
        {setup ? (
          <>
            {/* SVG made on our server by the qrcode library from the otpauth link. */}
            <div className="size-44 rounded-lg border bg-white p-2 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: setup.qr }} />
            <code aria-label="Setup key" className="select-all break-all rounded bg-muted px-2 py-1 text-center font-mono text-[12px]">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
          </>
        ) : !error ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : null}
      </div>
      <div className="flex justify-center"><SixDigits value={code} onChange={setCode} onComplete={submit} disabled={busy || !setup} /></div>
      {error && <ErrorLine text={error} className="text-center" />}
    </div>
  );
}

/** The recovery codes, shown once. */
export function RecoveryCodes({ codes, onDone, doneLabel = 'Continue' }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = React.useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(codes.join('\n')); toast.success('Recovery codes copied'); }
    catch { toast.error('Copy blocked. Write them down instead.'); }
  };
  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-muted-foreground">If you lose your phone, each code gets you in once. You will not see them again. Keep them in a password manager or on paper.</p>
      <ul className="grid list-none grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border bg-muted/40 px-4 py-3 font-mono text-[13px]">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={copy}><Copy />Copy</Button>
        <label className="ml-auto flex items-center gap-2 text-[13px]"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I saved them</label>
      </div>
      <Button type="button" className="h-10 w-full" disabled={!saved} onClick={onDone}>{doneLabel}</Button>
    </div>
  );
}
