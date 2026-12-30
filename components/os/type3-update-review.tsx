'use client';
import * as React from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/os/ui';

interface Approval { firm: string; provider: string; release: string; previousRelease: string; status: string; expires: string; summary: string }

export function Type3UpdateReview({ token }: { token: string }) {
  const [approval, setApproval] = React.useState<Approval | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState('');
  React.useEffect(() => {
    if (window.location.pathname === '/firm-update-review' && window.location.search) {
      window.history.replaceState(null, '', '/firm-update-review');
    }
    if (!/^[a-f0-9]{64}$/.test(token)) { setError('This approval link is invalid.'); return; }
    void fetch(`/api/type3/update-approval?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => { const data = await r.json(); if (!r.ok) throw new Error(data.error || 'Could not load approval.'); setApproval(data); })
      .catch((e) => setError(e.message || 'Could not load approval.'));
  }, [token]);

  const decide = async (decision: 'approve' | 'decline') => {
    setBusy(true);
    try {
      const response = await fetch('/api/type3/update-approval', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, decision }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save your response.');
      setDone(decision);
      setApproval((current) => current ? { ...current, status: decision === 'approve' ? 'approved' : 'declined' } : current);
    } catch (e: any) { setError(e?.message || 'Could not save your response.'); }
    finally { setBusy(false); }
  };

  const pending = approval?.status === 'pending' && !done;
  return (
    <main className="mx-auto grid min-h-screen max-w-2xl place-items-center px-4 py-12">
      <Panel className="w-full space-y-5 p-6 sm:p-8">
        <div><p className="text-sm text-muted-foreground">Nyaya Setu · firm application update</p><h1 className="mt-1 text-2xl font-semibold">Review update request</h1></div>
        {!approval && !error && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading the request…</div>}
        {approval && <div className="space-y-2 rounded-lg bg-muted/50 p-4 text-sm">
          <p><span className="text-muted-foreground">Firm:</span> {approval.firm}</p>
          <p><span className="text-muted-foreground">Release:</span> <code>{approval.previousRelease || 'Current release not recorded'}</code> → <code>{approval.release}</code></p>
          <div><p className="text-muted-foreground">What changes:</p><p className="mt-1 whitespace-pre-wrap">{approval.summary}</p></div>
          <p><span className="text-muted-foreground">Link expires:</span> {new Date(approval.expires).toLocaleString()}</p>
          <p className="text-muted-foreground">Approving allows the Nyaya Setu operator to update this firm’s dedicated {(approval.provider || 'gcp').toUpperCase()} VM to this release. The rollout creates a local PocketBase backup first and checks the installed application release and enabled voice service afterward.</p>
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {pending && <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void decide('approve')}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Approve update</Button>
          <Button disabled={busy} variant="outline" onClick={() => void decide('decline')}><X />Decline</Button>
        </div>}
        {done === 'approve' && <p role="status" className="text-sm">Approved. The update will be queued for your firm.</p>}
        {done === 'decline' && <p role="status" className="text-sm">Declined. Your firm will not receive this release in this rollout.</p>}
        {approval && !pending && !done && <p role="status" className="text-sm">This request is {approval.status}.</p>}
        <p className="text-xs text-muted-foreground">If you did not expect this request, don’t approve it. Opening this page alone does not authorize an update.</p>
      </Panel>
    </main>
  );
}
