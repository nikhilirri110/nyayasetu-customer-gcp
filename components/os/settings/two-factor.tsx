'use client';
// Settings → Two-step sign-in: an authenticator-app code after the password
// or email code. Turning it off, moving it to a new phone and new recovery
// codes all need a current code. The firm can require it (Admin → People).
import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/os/ui';
import { CodeStep, RecoveryCodes, SetupStep } from '@/components/os/auth/two-factor-steps';

type Status = { enabled: boolean; required: boolean; recovery_left: number };
type Mode =
  | { kind: 'idle' }
  | { kind: 'setup'; first: { secret: string; qr: string } | null }
  | { kind: 'prove'; then: 'phone' | 'codes' | 'off' }
  | { kind: 'codes'; codes: string[] };

const API = '/auth/two-factor';

export function TwoFactorSection() {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<Mode>({ kind: 'idle' });

  const load = React.useCallback(() => osApi<Status>(API).then((s) => { setStatus(s); setError(null); }).catch((e) => setError(e.message)), []);
  React.useEffect(() => { load(); }, [load]);

  const first = mode.kind === 'setup' ? mode.first : null;
  const start = React.useCallback(
    () => (first ? Promise.resolve(first) : osApi<{ secret: string; qr: string }>(API, { method: 'POST', json: { action: 'enroll' } })),
    [first],
  );

  if (error) return <p role="alert" className="rounded-xl border border-blocked/30 bg-blocked-soft px-4 py-3 text-[13px] text-blocked">{error}</p>;
  if (!status) return <div className="h-[72px] animate-pulse rounded-xl bg-muted" aria-busy="true" />;

  const done = () => { setMode({ kind: 'idle' }); load(); };

  if (mode.kind === 'setup') {
    return (
      <div className="max-w-md space-y-4 rounded-xl border bg-card p-5">
        <SetupStep
          start={start}
          confirm={async (code) => (await osApi<{ recovery_codes: string[] }>(API, { method: 'POST', json: { action: 'confirm', code } })).recovery_codes}
          onCodes={(codes) => { toast.success('Two-step sign-in is on'); setMode({ kind: 'codes', codes }); }}
        />
        <Button type="button" variant="ghost" size="sm" onClick={done}>Cancel</Button>
      </div>
    );
  }

  if (mode.kind === 'codes') {
    return (
      <div className="max-w-md rounded-xl border bg-card p-5">
        <p className="mb-3 text-[14px] font-medium">Save your recovery codes</p>
        <RecoveryCodes codes={mode.codes} onDone={done} doneLabel="Done" />
      </div>
    );
  }

  if (mode.kind === 'prove') {
    const then = mode.then;
    const label = then === 'off' ? 'Turn off' : 'Continue';
    return (
      <div className="max-w-md space-y-3 rounded-xl border bg-card p-5">
        <CodeStep
          intro="Enter a current code from your authenticator app."
          submitLabel={label}
          submit={async (p) => {
            if (then === 'phone') {
              const s = await osApi<{ secret: string; qr: string }>(API, { method: 'POST', json: { action: 'enroll', ...p } });
              setMode({ kind: 'setup', first: s });
            } else if (then === 'codes') {
              if (!p.code) throw new Error('Use a code from the app to make new recovery codes.');
              const r = await osApi<{ recovery_codes: string[] }>(API, { method: 'POST', json: { action: 'recovery', code: p.code } });
              setMode({ kind: 'codes', codes: r.recovery_codes });
            } else {
              await osApi(API, { method: 'POST', json: { action: 'disable', ...p } });
              toast.success('Two-step sign-in is off');
              done();
            }
          }}
        />
        <Button type="button" variant="ghost" size="sm" onClick={done}>Cancel</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {status.required && !status.enabled && (
        <p role="status" className="rounded-xl border border-primary/30 bg-accent-soft/60 px-4 py-3 text-[13px]">Your firm requires two-step sign-in. Turn it on now, or you will be asked at your next sign-in.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <ShieldCheck className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[14px] font-medium">
              Authenticator app {status.enabled ? <Pill tone="ok">On</Pill> : <Pill tone="muted">Off</Pill>}
            </p>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              {status.enabled
                ? `${status.recovery_left} recovery code${status.recovery_left === 1 ? '' : 's'} left${status.required ? ' · Required by your firm' : ''}`
                : 'A code from your phone each time you sign in.'}
            </p>
          </div>
        </div>
        {status.enabled ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setMode({ kind: 'prove', then: 'phone' })}>New phone</Button>
            <Button variant="outline" size="sm" onClick={() => setMode({ kind: 'prove', then: 'codes' })}>New recovery codes</Button>
            {!status.required && <Button variant="ghost" size="sm" onClick={() => setMode({ kind: 'prove', then: 'off' })}>Turn off</Button>}
          </div>
        ) : (
          <Button size="sm" onClick={() => setMode({ kind: 'setup', first: null })}>Turn on</Button>
        )}
      </div>
    </div>
  );
}
