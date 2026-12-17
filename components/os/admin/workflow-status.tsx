'use client';
// Admin, Model governance: zero data retention as checked against OpenRouter's
// live list (engine/src/workflow/zdr.ts), the decision model in use, and the
// OpenRouter spend by purpose. Hidden when the engine cannot answer.
import * as React from 'react';
import { Check, ShieldAlert } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { relTime } from '@/lib/os/format';
import { Pill, SectionTitle } from '@/components/os/ui';
import { DataTable, Mono } from './shared';

interface Status {
  error?: string;
  zdr?: { checkedAt: number; ok: boolean; error?: string; models: Record<string, { pinned: string[]; live: string[] }> };
  spend?: { spent: number; budget: number; by_purpose: Record<string, number> };
  decision_model?: string;
}

const usd = (n: number) => `$${(n || 0).toFixed(n >= 10 ? 0 : 2)}`;

export function WorkflowStatus() {
  const [s, setS] = React.useState<Status | null>(null);
  React.useEffect(() => {
    let live = true;
    osApi<Status>('/admin/workflow').then((r) => { if (live) setS(r); }).catch(() => { if (live) setS({ error: 'unavailable' }); });
    return () => { live = false; };
  }, []);
  if (!s || s.error || !s.zdr) return null;
  const models = Object.entries(s.zdr.models || {});
  const purposes = Object.entries(s.spend?.by_purpose || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <SectionTitle action={<span className="text-xs text-muted-foreground">{s.zdr.checkedAt ? `checked ${relTime(new Date(s.zdr.checkedAt).toISOString())}` : 'not checked yet'}</span>}>Zero data retention</SectionTitle>
      {!s.zdr.ok && (
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-judgment-soft px-3 py-2 text-[13px]">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-judgment" aria-hidden />
          <span>The live list could not be read{s.zdr.error ? ` (${s.zdr.error})` : ''}. OpenRouter models fail closed until it can.</span>
        </p>
      )}
      {models.length > 0 && (
        <DataTable>
          <thead><tr><th>Model</th><th>Pinned endpoints</th><th className="text-right">Status</th></tr></thead>
          <tbody>
            {models.map(([m, v]) => (
              <tr key={m} className={!v.live.length ? 'bg-blocked/[0.04]' : undefined}>
                <td><Mono className="text-[12.5px]">{m}</Mono>{m === s.decision_model && <div className="mt-0.5 text-xs text-muted-foreground">Email triage decisions</div>}</td>
                <td className="text-[13px] text-muted-foreground">{v.pinned.map((p) => <span key={p} className={v.live.includes(p) ? undefined : 'line-through'}>{p} </span>)}</td>
                <td className="text-right">{v.live.length ? <Pill tone="ok" icon={<Check className="size-3" />}>Zero retention</Pill> : <Pill tone="blocked">Blocked</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {s.spend && (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          OpenRouter spend {usd(s.spend.spent)} of {usd(s.spend.budget)}{purposes.length ? `: ${purposes.map(([k, v]) => `${k} ${usd(v)}`).join(', ')}` : ''}. At the limit, OpenRouter models stop and email triage uses rules only.
        </p>
      )}
    </section>
  );
}
