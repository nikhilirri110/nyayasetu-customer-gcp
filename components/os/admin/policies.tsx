'use client';
// Policies: default execution policy and the capability registry.
import { Check, Lock, Minus } from 'lucide-react';
import { Pill, RiskBadge, SectionTitle } from '@/components/os/ui';
import type { ExecutionPolicy, FirmRecord } from '@/lib/os/types';
import { CAPABILITIES, RISK_CLASSES, RULE_LABEL } from './registry-data';
import { DataTable, Lede, Mono } from './shared';
import { terms, lawyerWord } from '@/lib/os/country';

export function Policies({ firm }: { firm: FirmRecord | null }) {
  const defaults: ExecutionPolicy = { class_0: 'automatic', class_1: 'automatic', class_2: 'automatic', class_3: 'approval', class_4: 'blocked', ...(firm?.settings?.default_execution_policy || {}) };
  return (
    <div className="space-y-10">
      <Lede>Each capability has a fixed risk class. A step runs, waits for a named {lawyerWord()}, or is blocked, and the reason is recorded.</Lede>

      <section>
        <SectionTitle>Default execution policy</SectionTitle>
        <div className="divide-y rounded-xl border bg-card">
          {RISK_CLASSES.map((r) => {
            const rule = defaults[`class_${r.cls}` as const];
            return (
              <div key={r.cls} title={`For example: ${r.examples.join(', ')}`} className="grid gap-x-8 gap-y-1.5 px-5 py-4 sm:grid-cols-[240px_minmax(0,1fr)_auto] sm:items-center">
                <div className="flex items-center gap-2.5"><span className="w-5 font-mono text-xs text-muted-foreground">C{r.cls}</span><span className="text-[14px] font-medium">{r.label}</span></div>
                <p className="min-w-0 text-[13px] leading-relaxed text-pretty text-muted-foreground">{r.explain}</p>
                <div className="flex items-center gap-1.5 sm:justify-end">
                  <Pill tone={rule === 'automatic' ? 'ok' : rule === 'approval' ? 'judgment' : 'blocked'}>{RULE_LABEL[rule]}</Pill>
                  {r.lockedNote && <span title={r.lockedNote} className="inline-flex"><Lock className="size-3.5 text-muted-foreground" aria-label="Floor: cannot be lowered" /></span>}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Each {terms().matter} can tighten this at opening. The C3 and C4 floors cannot be lowered.</p>
      </section>

      <section>
        <SectionTitle action={<span className="text-xs text-muted-foreground nums">{CAPABILITIES.length} capabilities · {CAPABILITIES.filter((c) => c.usesModel).length} use a model</span>}>Capability registry</SectionTitle>
        <DataTable>
          <thead><tr><th>Capability</th><th>What it does</th><th>Risk class</th><th className="text-center">Uses a model</th><th>Default</th></tr></thead>
          <tbody>
            {CAPABILITIES.map((c) => {
              const rule = defaults[`class_${c.risk}` as const];
              return (
                <tr key={c.id}>
                  <td className="min-w-[210px]"><div className="font-medium">{c.label}</div><Mono className="text-muted-foreground">{c.id}</Mono></td>
                  <td className="min-w-[280px] text-[13px] leading-relaxed text-muted-foreground">{c.description}</td>
                  <td className="whitespace-nowrap"><RiskBadge riskClass={c.risk} /></td>
                  <td className="text-center">{c.usesModel ? <Check className="mx-auto size-4 text-foreground/70" aria-label="Yes" /> : <Minus className="mx-auto size-4 text-muted-foreground/40" aria-label="No" />}</td>
                  <td className="whitespace-nowrap text-[13px] text-muted-foreground">{RULE_LABEL[rule]}</td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
        <p className="mt-3 text-xs text-muted-foreground">An unknown capability is treated as C4 and blocked.</p>
      </section>
    </div>
  );
}
