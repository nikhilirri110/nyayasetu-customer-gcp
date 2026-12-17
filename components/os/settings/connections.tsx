'use client';
// Settings → Connected apps, Claude Code, ChatGPT & Claude.ai, Word & Outlook.
// Every connection is a revocable token bound to the lawyer: same matter
// boundary, same policy, same audit trail as the web app.
import * as React from 'react';
import { ArrowUpRight, KeyRound, Loader2, Plug, RefreshCw, TerminalSquare, FileText, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { osApi } from '@/lib/os/pb';
import { relTime, shortDate } from '@/lib/os/format';
import { Button } from '@/components/ui/button';
import { CopyField, RowSkeleton } from './primitives';
import { terms } from '@/lib/os/country';

type TokenRow = { id: string; name: string; kind: 'personal' | 'addin'; prefix: string; expires: string; last_used: string | null; created: string };
type AppRow = { client: string; created: string; last_used: string | null; expires: string; scopes: string[] };
type TokenList = { tokens: TokenRow[]; apps: AppRow[] };

export function useTokens() {
  const [data, setData] = React.useState<TokenList | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    try { setData(await osApi<TokenList>('/tokens')); setError(null); }
    catch (e: any) { setError(e?.message || 'Could not load connections'); }
  }, []);
  React.useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}

export function useOrigin() {
  const [o, setO] = React.useState('');
  React.useEffect(() => setO(window.location.origin), []);
  return o;
}

/* ── Connected apps ─────────────────────────────────────────────────────── */

export function ConnectedApps({ tokens }: { tokens: ReturnType<typeof useTokens> }) {
  const { data, error, reload } = tokens;
  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 text-[13.5px]">
        <span className="text-blocked">{error}</span>
        <Button variant="outline" size="sm" onClick={reload}><RefreshCw />Retry</Button>
      </div>
    );
  }
  if (!data) return <RowSkeleton rows={2} />;
  const rows = [
    ...data.apps.map((a) => ({ key: `app:${a.client}`, name: a.client, kind: 'Connector · OAuth', last: a.last_used, expires: a.expires, revoke: { client: a.client } as const })),
    ...data.tokens.map((t) => ({ key: t.id, name: t.name, kind: t.kind === 'addin' ? 'Office add-in' : `Access token · ${t.prefix}…`, last: t.last_used, expires: t.expires, revoke: { id: t.id } as const })),
  ];
  if (!rows.length) return <p className="pt-0.5 text-[13.5px] text-muted-foreground">Nothing connected yet.</p>;
  return (
    <ul className="divide-y divide-border/70 rounded-xl border bg-card">
      {rows.map((r) => <AppRowItem key={r.key} row={r} onRevoked={reload} />)}
    </ul>
  );
}

function AppRowItem({ row, onRevoked }: { row: { name: string; kind: string; last: string | null; expires: string; revoke: { id: string } | { client: string } }; onRevoked: () => void }) {
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(false), 4000); return () => clearTimeout(t); }, [confirm]);
  const revoke = async () => {
    setBusy(true);
    try {
      const q = 'id' in row.revoke ? `id=${encodeURIComponent(row.revoke.id)}` : `client=${encodeURIComponent(row.revoke.client)}`;
      await osApi(`/tokens?${q}`, { method: 'DELETE' });
      toast.success(`${row.name} disconnected`);
      onRevoked();
    } catch (e: any) {
      toast.error(e?.message || 'Could not revoke');
      setBusy(false);
    }
  };
  const Icon = row.kind.startsWith('Connector') ? Plug : row.kind === 'Office add-in' ? FileText : KeyRound;
  return (
    <li className="group flex items-center gap-3.5 px-5 py-3.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground"><Icon className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-medium">{row.name}</p>
        <p className="mt-0.5 text-xs leading-[18px] text-muted-foreground sm:truncate">
          {row.kind} · {row.last ? `used ${relTime(row.last)}` : 'never used'} · expires {shortDate(row.expires)}
        </p>
      </div>
      <Button
        variant={confirm ? 'destructive' : 'ghost'}
        size="sm"
        className={cn('h-8 px-3', !confirm && 'text-muted-foreground hover:text-blocked', !confirm && !busy && 'opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100')}
        disabled={busy}
        onClick={() => (confirm ? revoke() : setConfirm(true))}
        aria-label={confirm ? `Confirm revoking ${row.name}` : `Revoke ${row.name}`}
      >
        {busy && <Loader2 className="animate-spin" />}{confirm ? 'Revoke now' : 'Revoke'}
      </Button>
    </li>
  );
}

/* ── Claude Code ────────────────────────────────────────────────────────── */

export function ClaudeCode({ onCreated }: { onCreated: () => void }) {
  const origin = useOrigin();
  const [busy, setBusy] = React.useState(false);
  const [token, setToken] = React.useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    try {
      const r = await osApi<{ token: string }>('/tokens', { method: 'POST', json: { name: 'Claude Code' } });
      setToken(r.token);
      onCreated();
    } catch (e: any) {
      toast.error(e?.message || 'Could not create a token');
    } finally {
      setBusy(false);
    }
  };
  const command = `claude mcp add --transport http councilgpt ${origin}/api/mcp --header "Authorization: Bearer ${token || '<token>'}"`;

  if (!token) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={create} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <TerminalSquare />}Create token</Button>
          <span className="text-[13px] text-muted-foreground">90 days · revocable</span>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted-foreground">Run this in your terminal. The token is shown once.</p>
      <CopyField value={command} wrap emphasis label="Claude Code command" />
      <details className="group text-[13px]">
        <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">Token only</summary>
        <CopyField value={token} wrap className="mt-2" label="Access token" />
      </details>
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => setToken(null)}>Done</Button>
    </div>
  );
}

/* ── ChatGPT & Claude.ai ────────────────────────────────────────────────── */

export function Connectors() {
  const origin = useOrigin();
  return (
    <div className="space-y-4">
      <CopyField value={`${origin || '…'}/api/mcp`} label="Connector URL" />
      <ol className="space-y-1.5 text-[13.5px] leading-6">
        <li className="flex gap-2.5"><Step n={1} />Add a custom connector and paste the URL.</li>
        <li className="flex gap-2.5"><Step n={2} />Sign in to Nyaya Setu when asked, then approve.</li>
        <li className="flex gap-2.5"><Step n={3} />Ask about your {terms().matters}. Approvals stay here.</li>
      </ol>
      <p className="text-xs text-muted-foreground">ChatGPT: Settings → Apps &amp; Connectors → Create. Claude.ai: Settings → Connectors → Add custom connector.</p>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return <span className="mt-[3px] grid size-[18px] shrink-0 place-items-center rounded-full bg-foreground/[0.07] font-mono text-[11px] font-semibold tabular-nums text-muted-foreground" aria-hidden>{n}</span>;
}

/* ── Word & Outlook ─────────────────────────────────────────────────────── */

export function OfficePairing() {
  const [code, setCode] = React.useState<{ code: string; expires: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { if (!code) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [code]);

  const get = async () => {
    setBusy(true);
    try { setCode(await osApi('/tokens/pair', { method: 'POST' })); setNow(Date.now()); }
    catch (e: any) { toast.error(e?.message || 'Could not create a pairing code'); }
    finally { setBusy(false); }
  };

  const left = code ? Math.max(0, Math.floor((Date.parse(code.expires) - now) / 1000)) : 0;
  const expired = !!code && left === 0;
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      {code && !expired ? (
        <div className="rounded-xl border bg-card px-5 py-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Enter in the add-in</p>
              <p className="mt-1 select-all font-mono text-[34px] font-semibold leading-none tracking-[0.12em] tabular-nums sm:text-[40px]" aria-live="polite">{code.code}</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-sm tabular-nums text-muted-foreground" aria-label={`Expires in ${mmss}`}>{mmss}</p>
              <button onClick={get} className="mt-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">New code</button>
            </div>
          </div>
          <div className="mt-4 h-[3px] overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${(left / 600) * 100}%` }} />
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={get} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{expired ? 'Get a new code' : 'Get pairing code'}</Button>
          <span className="text-[13px] text-muted-foreground">{expired ? 'That code expired.' : 'Valid 10 minutes, once.'}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <a href="/addins/word/manifest.xml" download className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"><FileText className="size-3.5" />Word manifest<ArrowUpRight className="size-3" /></a>
        <a href="/addins/outlook/manifest.xml" download className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"><Mail className="size-3.5" />Outlook manifest<ArrowUpRight className="size-3" /></a>
      </div>
    </div>
  );
}
