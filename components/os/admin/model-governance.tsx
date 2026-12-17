'use client';
// Model governance: the model gateway as the firm sees it (plan §11).
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowRight, Ban, Check, Globe2, Lock, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Panel, Pill, SectionTitle } from '@/components/os/ui';
import { osApi } from '@/lib/os/pb';
import type { FirmRecord, UserRecord } from '@/lib/os/types';
import { APPROVED_MODELS } from './registry-data';
import { REGION_NAME, inCountry, useDeployment, type Deployment, type Region } from './deployment';
import { DataTable, Lede, Mono, Skeleton } from './shared';
import { terms, country } from '@/lib/os/country';
import { useFeatures } from '@/components/os/features';
import { WORKFLOW_FLAGS, WORKFLOW_LABEL, type WorkflowFlag } from '@/lib/os/workflow';
import { WorkflowStatus } from './workflow-status';
import { FirmCauselistNames } from './firm-causelist-names';

type ToggleKey = 'decision_checks' | 'independent_council' | 'single_region' | 'voice_agent' | 'knowledge_graph' | 'web_browser' | 'push_show_matter' | WorkflowFlag;

const TOGGLES: { key: ToggleKey; label: string; on: string; off: string }[] = [
  { key: 'decision_checks', label: 'Calibrated decision checks (Jev)', on: 'Each issue gets a calibrated support and consent check. Weakly supported issues go to the Council, never to a lawyer as settled.', off: 'No third-party check model is called. Issues go straight to evidence verification and the Council.' },
  { key: 'independent_council', label: 'Independent Council reviewer', on: 'High-severity and ambiguous issues are re-read by a second model family (GPT-6, US Azure, zero retention). Disagreement is shown, never averaged away.', get off() { return `The Council runs on Claude only. No ${terms().matter} text goes to a second model provider.`; } },
  { key: 'voice_agent', label: 'Nyaya Setu voice', get on() { return `Speech runs on Gemini Live in a Google US region${country().code === 'IN' ? ', outside India' : ''}, with no training on firm data. Voice cannot approve or send, and never touches AI-restricted or region-locked ${terms().matters}.`; }, off: 'The voice button is hidden. No audio leaves the firm.' },
  { key: 'knowledge_graph', label: 'Knowledge graph', get on() { return `Nyaya Setu maps each ${terms().matter} into people, organisations, events, laws and claims, with verified quotes. A one-off model cost per ${terms().matter}.`; }, off: 'No graph is built. The Graph tab is hidden and Nyaya Setu answers from document passages only.' },
  { key: 'web_browser', label: "Nyaya Setu's browser", get on() { return `Each ${terms().matter} gets its own browser that Nyaya Setu can work in on the web (court portals, agency sites, forms). Lawyers watch it live and can take over. It stops for CAPTCHAs and logins, and before anything is submitted, paid, filed or sent.`; }, off: 'Nyaya Setu does not browse the web. The Browser tab and page are hidden.' },
  { key: 'email_triage', label: WORKFLOW_LABEL.email_triage, on: 'Lawyers connect their own mailbox. Nyaya Setu sorts new mail and drafts replies; nothing is sent. A zero-retention decision model helps only if Calibrated decision checks is on.', off: 'No mailbox can be connected. The Inbox is hidden.' },
  { key: 'calendar', label: WORKFLOW_LABEL.calendar, on: 'Lawyers can connect their own calendar (read only unless they choose to add events) and see hearings, deadlines, tasks and clashes in one place. Viewing it uses no AI.', off: 'No calendar can be connected. The Calendar page is hidden.' },
  { key: 'daily_brief', label: WORKFLOW_LABEL.daily_brief, on: 'Lawyers can turn on a morning and end-of-day brief, and email reminders 3 days and 1 day before hearings and filing deadlines.', off: 'No briefs or reminders are sent.' },
  { key: 'hearing_capture', label: WORKFLOW_LABEL.hearing_capture, on: 'Lawyers add notes after a hearing; Nyaya Setu proposes the next date, deadlines and tasks with the quote behind each. Nothing changes until someone approves.', off: 'No hearing notes. Dates and tasks are added by hand.' },
  { key: 'closure_workflow', label: WORKFLOW_LABEL.closure_workflow, get on() { return `Closing a ${terms().matter} is a checklist, with a closure report and lessons learned drafted by Nyaya Setu for review.`; }, get off() { return `${terms().Matters} close without a checklist.`; } },
  { key: 'knowledge_cards', label: WORKFLOW_LABEL.knowledge_cards, get on() { return `A closed ${terms().matter} suggests one anonymised lesson for the whole firm. It is searchable only after a knowledge lawyer, partner or admin approves it.`; }, get off() { return `Lessons stay inside each ${terms().matter}.`; } },
  { key: 'push_show_matter', get label() { return `Show the ${terms().matter} reference in phone notifications`; }, get on() { return `A notification on a lawyer’s phone carries the ${terms().matter}’s short reference, so it can show on a lock screen. Nothing else about the ${terms().matter}, client or documents is ever included.`; }, get off() { return `Phone notifications only say that something needs attention. They never name a ${terms().matter}, client or document.`; } },
  { key: 'single_region', label: 'Require single-region processing', get on() { return country().code === 'IN' ? `Every ${terms().matter} stays in India. Until Claude on AWS Bedrock in Mumbai is live, Nyaya Setu’s model steps fail closed.` : `Every ${terms().matter} stays in its own region. Where Claude is not pinned there, model steps fail closed.`; }, off: 'Residency follows each client’s AI policy.' },
];

const PATH: [string, string?][] = [['Plan step'], ['Policy engine', 'risk class · client AI policy'], ['Residency check'], ['Exact-id allowlist'], ['Approved model']];

export function ModelGovernance({ firm, loading, me }: { firm: FirmRecord | null; loading: boolean; me: UserRecord | null }) {
  const features = useFeatures();
  const mp = (firm?.settings?.model_policy || {}) as Record<string, any>;
  const residency = firm?.settings?.residency;
  const canEdit = me?.role === 'admin' || me?.role === 'partner';
  const [pending, setPending] = React.useState<ToggleKey | null>(null);
  const [optimistic, setOptimistic] = React.useState<Partial<Record<ToggleKey, boolean>>>({});

  const value = (k: ToggleKey): boolean => {
    if (optimistic[k] !== undefined) return optimistic[k]!;
    if (k === 'single_region') return !!residency?.single_region;
    if (k === 'push_show_matter') return firm?.push_show_matter === true; // off unless an administrator turns it on
    if (k === 'voice_agent') return mp.voice_agent === true; // off unless turned on
    if (k === 'web_browser') return mp.web_browser === true; // off unless turned on
    if ((WORKFLOW_FLAGS as readonly string[]).includes(k)) return mp[k] === true; // off unless turned on
    return mp[k] !== false; // engine default: on unless explicitly disabled
  };

  const flip = async (k: ToggleKey, v: boolean) => {
    setPending(k);
    setOptimistic((o) => ({ ...o, [k]: v }));
    try {
      await osApi('/firm', { method: 'POST', json: { [k]: v } });
      toast.success(k === 'push_show_matter' ? 'Phone notifications updated' : 'Model governance updated', { description: 'Recorded in the audit trail.' });
    } catch (e: any) {
      setOptimistic((o) => { const n = { ...o }; delete n[k]; return n; });
      toast.error('Not changed', { description: e?.message });
    } finally {
      setPending(null);
    }
  };
  React.useEffect(() => { setOptimistic({}); }, [firm?.updated]);

  const allow: string[] = Array.isArray(mp.allowed_models) ? mp.allowed_models : [];
  const { deployment: dep, error: depError } = useDeployment();
  const rows = dep ? modelRows(dep) : [];
  const site = dep?.country || country().code;
  const outside = rows.filter((r) => r.running && !inCountry(r.region, site) && !(r.toggle && !value(r.toggle)));
  const activeCount = rows.filter((r) => r.running && !(r.toggle && !value(r.toggle))).length;

  return (
    <div className="space-y-10">
      <Lede>Every model call passes one gateway: exact approved model ids, permitted regions, zero retention. Anything else is refused.</Lede>

      {/* Gateway path */}
      <Panel className="p-5 sm:p-6">
        <SectionTitle>Request path</SectionTitle>
        <ol className="mt-1 flex flex-col gap-2 text-[13px] md:flex-row md:flex-wrap md:items-center">
          {PATH.map(([s, sub], i, a) => (
            <li key={s} className="flex items-center gap-2">
              <span className="rounded-lg border bg-foreground/[0.025] px-3 py-1.5 leading-tight">
                <span className="font-medium">{s}</span>
                {sub && <span className="ml-1.5 text-muted-foreground">{sub}</span>}
              </span>
              {i < a.length - 1 && <ArrowRight className="hidden size-3.5 shrink-0 text-muted-foreground/70 md:block" aria-hidden />}
            </li>
          ))}
        </ol>
        <p className="mt-5 flex items-start gap-2 border-t pt-4 text-[13px] leading-relaxed text-muted-foreground">
          <Ban className="mt-0.5 size-3.5 shrink-0 text-blocked" aria-hidden />
          <span><span className="font-medium text-foreground">Fail closed.</span> A request no approved model can serve is refused, never re-routed. The refusal and its rule go to the plan step and the audit trail.</span>
        </p>
      </Panel>

      {/* Approved models */}
      <section>
        <SectionTitle action={dep ? <span className="text-xs text-muted-foreground nums">{activeCount} of {rows.length} active</span> : undefined}>Approved models</SectionTitle>
        <DataTable>
          <thead><tr><th>Model</th><th>Role</th><th>Where it runs</th><th>Retention</th><th className="text-right">Status</th></tr></thead>
          <tbody>
            {!dep && !depError && <tr><td colSpan={5}><Skeleton className="h-6 w-2/3" /></td></tr>}
            {depError && <tr><td colSpan={5} className="text-blocked">Could not read where models run: {depError}</td></tr>}
            {rows.map((m) => {
              const off = m.toggle ? !value(m.toggle) : false;
              const away = !inCountry(m.region, site);
              return (
                <tr key={m.key} className={off || !m.running ? 'opacity-60' : undefined}>
                  <td className="min-w-[180px]"><Mono className="text-[12.5px] font-medium">{m.id}</Mono><div className="mt-0.5 text-xs text-muted-foreground">{m.family}</div></td>
                  <td className="min-w-[200px] leading-relaxed">{m.role}</td>
                  <td className="min-w-[190px] text-[13px] leading-relaxed text-muted-foreground">
                    {m.where}
                    {away && <div className="mt-1.5"><Pill tone="judgment" icon={<Globe2 className="size-3" />}>{site === 'IN' ? 'Outside India' : 'Not pinned to the US'}</Pill></div>}
                  </td>
                  <td className="min-w-[210px] text-[13px] leading-relaxed text-muted-foreground">{m.retention}</td>
                  <td className="text-right">{off ? <Pill tone="muted">Disabled</Pill> : !m.running ? <span title={m.why}><Pill tone="blocked">Not running</Pill></span> : <Pill tone="ok" icon={<Check className="size-3" />}>Active</Pill>}</td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-ok" aria-hidden />No training on customer data{mp.training_on_customer_data === false ? ' (firm record)' : ''}</span>
          <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5" aria-hidden />Zero data retention {mp.zero_data_retention ? 'required' : 'not recorded'}</span>
          {loading ? <Skeleton className="h-4 w-56" /> : allow.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span>Firm allowlist</span>
              {allow.map((a) => <span key={a} className="rounded bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-foreground/75">{a}</span>)}
            </span>
          )}
        </div>
      </section>

      {/* Toggles */}
      <section>
        <SectionTitle action={!canEdit && !loading ? <span title="Administrators and partners change firm controls"><Pill tone="muted" icon={<Lock className="size-3" />}>View only</Pill></span> : undefined}>Firm controls</SectionTitle>
        <div className="divide-y rounded-xl border bg-card">
          {TOGGLES.filter((t) => t.key !== 'web_browser' || features.browser).map((t) => {
            const v = value(t.key);
            return (
              <div key={t.key} className="flex items-center gap-6 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`t-${t.key}`} className="text-[14px] font-medium">{t.label}</label>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-pretty text-muted-foreground">{v ? t.on : t.off}</p>
                  {t.key === 'push_show_matter' && canEdit && me?.role !== 'admin' && <p className="mt-1 text-xs text-muted-foreground">Administrators only</p>}
                </div>
                <Switch id={`t-${t.key}`} checked={v} disabled={!canEdit || (t.key === 'push_show_matter' && me?.role !== 'admin') || pending === t.key || loading} onCheckedChange={(nv) => flip(t.key, nv)} aria-label={t.label} />
              </div>
            );
          })}
        </div>
        {residency?.note && <p className="mt-3 text-xs text-muted-foreground">{residency.note}</p>}
      </section>

      {site === 'IN' && <FirmCauselistNames firm={firm} admin={me?.role === 'admin'} loading={loading} />}

      <WorkflowStatus />

      {/* Honest caveats, stated once */}
      <section>
        <SectionTitle>Open items</SectionTitle>
        <ul className="divide-y rounded-xl border bg-card text-[13px]">
          {dep && outside.length > 0 && (
            <li className="flex items-start gap-3 px-5 py-4">
              <Globe2 className="mt-0.5 size-4 shrink-0 text-judgment" aria-hidden />
              <div className="min-w-0">
                <p className="font-medium">{site === 'IN' ? 'Some processing happens outside India' : 'Some processing is not pinned to the United States'}</p>
                <p className="mt-0.5 leading-relaxed text-pretty text-muted-foreground">
                  {outside.map((r) => `${r.label} (${REGION_NAME[r.region]})`).join('; ')}.{' '}
                  {site === 'IN'
                    ? 'No approved provider runs these in India yet. Turn on single-region processing to keep everything in India (model steps then fail closed).'
                    : 'Claude can be pinned to US-only inference; Google serves transcription only from its global endpoint.'}
                </p>
              </div>
            </li>
          )}
          <li className="flex items-start gap-3 px-5 py-4">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-judgment" aria-hidden />
            <div className="min-w-0">
              <p className="font-medium">TypeSafe Jev needs counsel review before production use</p>
              <p className="mt-0.5 leading-relaxed text-pretty text-muted-foreground">
                OpenRouter enforces zero-retention routing, but TypeSafe’s own privacy terms are not yet reviewed for privileged work (control MOD-02). Until then, keep decision checks to demonstration and public-record {terms().matters}.
              </p>
            </div>
          </li>
        </ul>
      </section>
    </div>
  );
}

interface Row { key: string; id: string; family: string; role: string; where: string; retention: string; region: Region; running: boolean; why?: string; label: string; toggle?: ToggleKey }

/** One row per model this deployment actually calls, from the running configuration. */
function modelRows(d: Deployment): Row[] {
  const reg = (id: string) => APPROVED_MODELS.find((m) => m.id === id);
  const noKey = 'No OpenRouter key is configured on this server, so this does not run.';
  const google = 'Google Cloud terms: no training on customer data; zero data retention not yet configured';
  const gpt = reg('openai/gpt-6-sol');
  const jev = reg('typesafe/jev-1.13');
  return [
    ...d.claude.models.map((m) => ({ key: m.id, id: m.id, family: 'Anthropic Claude', role: m.roles.join(', '), where: d.claude.where, retention: d.claude.retention, region: d.claude.region, running: true, label: `Claude (${m.id})` })),
    { key: 'reviewer', id: d.reviewer.model || 'openai/gpt-6-sol', family: 'OpenAI GPT-6', role: gpt?.role || 'Independent Council reviewer', where: gpt?.where || 'OpenRouter, US', retention: gpt?.retention || '', region: d.reviewer.region, running: d.reviewer.running, why: noKey, label: 'Council reviewer', toggle: 'independent_council' },
    { key: 'decisions', id: d.decisions.model, family: 'TypeSafe Jev', role: jev?.role || 'Calibrated decision checks', where: 'OpenRouter, US', retention: jev?.retention || '', region: d.decisions.region, running: d.decisions.running, why: noKey, label: 'Decision checks', toggle: 'decision_checks' },
    { key: 'voice', id: d.voice.model, family: 'Google Gemini Live', role: 'Nyaya Setu voice (speech only; answers come from Claude)', where: d.voice.where, retention: google, region: d.voice.region, running: true, label: 'Nyaya Setu voice', toggle: 'voice_agent' },
    { key: 'transcription', id: d.transcription.model, family: d.transcription.region === 'LOCAL' ? 'Whisper' : 'Google Gemini', role: 'Transcribing intake recordings', where: d.transcription.where, retention: d.transcription.region === 'LOCAL' ? 'Stays on this server' : google, region: d.transcription.region, running: true, label: 'Transcription' },
  ];
}
