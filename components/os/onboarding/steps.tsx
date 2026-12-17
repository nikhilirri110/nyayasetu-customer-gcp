'use client';
// The six steps of the new-matter flow (plan §6.6) + the review before opening.
import * as React from 'react';
import { motion } from 'motion/react';
import {
  Building2, Check, CloudUpload, FileText, FolderOpen, FolderTree, Lock, Mail, ShieldAlert, ShieldCheck, Trash2, Users, Scale, Info, Database, Globe2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Avatar, Pill, SectionTitle } from '@/components/os/ui';
import type { ClientRecord, FirmRecord, PlaybookRecord, UserRecord, ExecutionRule } from '@/lib/os/types';
import { CAPABILITIES, RISK_CLASSES, RULE_LABEL } from '@/components/os/admin/registry-data';
import {
  ChipsInput, Field, NativeSelect, Note, Segmented, StepHeader, TextInput, ToggleChips, inputCls,
} from './fields';
import {
  CLASSIFICATION_LABEL, jurisdictionSuggestions, matterTypes, permittedUses, practices, prohibitedUses, residencyOptions,
  explainPolicy, hasHeard, heardErrors, type Draft, type DraftFile, type Errors,
  ALL_STEPS,
} from './draft';
import { useCountry } from '@/components/os/country';
import { terms, lawyerWord } from '@/lib/os/country';

type Set = (patch: Partial<Draft>) => void;
interface StepProps { d: Draft; set: Set; errors: Errors }

// ─── 1 · Identity ──────────────────────────────────────────────────────────
export function IdentityStep({ d, set, errors, clients, playbooks, clientsLoading, onPickClient }: StepProps & {
  clients: ClientRecord[]; playbooks: PlaybookRecord[]; clientsLoading: boolean; onPickClient: (c: ClientRecord | null) => void;
}) {
  const country = useCountry();
  return (
    <div>
      <StepHeader n={1} title={`${terms().Matter} identity`} lede="Who the work is for, and how everything on it is classified." />
      <div className="grid gap-7">
        <Field label="Client" required error={errors.client} hint={d.clientMode === 'new' ? `A new client record is created when the ${terms().matter} opens.` : undefined}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Segmented ariaLabel="Client source" value={d.clientMode} onChange={(v) => { set({ clientMode: v }); if (v === 'new') onPickClient(null); }} className="self-start"
              options={[{ value: 'existing', label: 'Existing client' }, { value: 'new', label: 'New client' }]} />
            {d.clientMode === 'existing' ? (
              <NativeSelect aria-invalid={!!errors.client} value={d.clientId} disabled={clientsLoading}
                onChange={(e) => { const c = clients.find((x) => x.id === e.target.value) || null; set({ clientId: e.target.value }); onPickClient(c); }}
                className="sm:flex-1">
                <option value="">{clientsLoading ? 'Loading clients…' : 'Choose a client'}</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.industry ? ` · ${c.industry}` : ''}</option>)}
              </NativeSelect>
            ) : (
              <TextInput aria-invalid={!!errors.client} autoFocus placeholder="Client legal name" value={d.clientName} onChange={(e) => set({ clientName: e.target.value })} className="sm:flex-1" />
            )}
          </div>
        </Field>

        <div className="grid gap-x-6 gap-y-7 sm:grid-cols-[1fr_200px]">
          <Field label={`${terms().Matter} name`} required error={errors.name} htmlFor="m-name">
            <input id="m-name" aria-invalid={!!errors.name} value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder={country.code === 'IN' ? 'Ravi Kumar v. State of Telangana' : 'Project Aurora: acquisition of Halden Systems'}
              className={cn(inputCls, 'h-11 text-[16px] font-medium')} />
          </Field>
          <Field label={`${terms().MatterNumber}`} required error={errors.number} htmlFor="m-num">
            <input id="m-num" aria-invalid={!!errors.number} value={d.number} onChange={(e) => set({ number: e.target.value })} placeholder={`${String(new Date().getFullYear() % 100).padStart(2, '0')}-0419`}
              className={cn(inputCls, 'h-11 font-mono')} />
          </Field>
        </div>

        <div className="grid gap-x-6 gap-y-7 sm:grid-cols-2">
          <Field label="Practice">
            <NativeSelect value={d.practice} onChange={(e) => set({ practice: e.target.value })}>{practices().map((p) => <option key={p}>{p}</option>)}</NativeSelect>
          </Field>
          <Field label={`${terms().Matter} type`}>
            <NativeSelect value={d.matterType} onChange={(e) => set({ matterType: e.target.value })}>{matterTypes().map((p) => <option key={p}>{p}</option>)}</NativeSelect>
          </Field>
        </div>

        <Field label="Jurisdictions" required error={errors.jurisdictions} hint="Governing law first. Press Enter to add.">
          <ChipsInput value={d.jurisdictions} onChange={(v) => set({ jurisdictions: v })} placeholder={`${country.jurisdictions.slice(0, 2).join(', ')}…`} suggestions={jurisdictionSuggestions()} />
        </Field>

        <div className="grid gap-x-6 gap-y-7 sm:grid-cols-2">
          {/* Fixed by the deployment (COUNTRY_CODE): the India site only opens Indian matters. */}
          <Field label="Data region" hint={country.regionHint}>
            <div className="flex h-10 items-center gap-2 rounded-lg border bg-muted/40 px-3 text-sm" aria-label={`Data region: ${country.name}`}>
              <Globe2 className="size-4 text-muted-foreground" />{country.name}
            </div>
          </Field>
          <Field label="Classification" hint="Applied to every work product and export.">
            <Segmented ariaLabel="Classification" value={d.classification} onChange={(v) => set({ classification: v })}
              options={(Object.keys(CLASSIFICATION_LABEL) as Draft['classification'][]).map((k) => ({ value: k, label: k === 'privileged_confidential' ? 'Privileged' : CLASSIFICATION_LABEL[k] }))} />
          </Field>
        </div>

        {playbooks.length > 0 && (
          <Field label="Playbook" hint="Nyaya Setu reviews against these positions and flags deviations.">
            <NativeSelect value={d.playbook} onChange={(e) => set({ playbook: e.target.value })}>
              <option value="">No playbook (review against market norms)</option>
              {playbooks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelect>
          </Field>
        )}
      </div>
    </div>
  );
}

// ─── 2 · People & walls ───────────────────────────────────────────────────
type Membership = 'none' | 'team' | 'walled';
export function PeopleStep({ d, set, errors, users, me, loading }: StepProps & { users: UserRecord[]; me: UserRecord | null; loading: boolean }) {
  const others = users.filter((u) => u.id !== me?.id);
  const status = (id: string): Membership => (d.team.includes(id) ? 'team' : d.walled.includes(id) ? 'walled' : 'none');
  const setStatus = (id: string, s: Membership) => {
    const team = d.team.filter((x) => x !== id);
    const walled = d.walled.filter((x) => x !== id);
    if (s === 'team') team.push(id);
    if (s === 'walled') walled.push(id);
    set({ team, walled, responsiblePartner: s === 'walled' && d.responsiblePartner === id ? '' : d.responsiblePartner });
  };
  const partnerCandidates = users.filter((u) => (u.id === me?.id || d.team.includes(u.id)) && (u.role === 'partner'));
  const allCandidates = users.filter((u) => u.id === me?.id || d.team.includes(u.id));
  const walledUsers = users.filter((u) => d.walled.includes(u.id));

  return (
    <div>
      <StepHeader n={2} title="People & ethical walls" lede={`Only the ${terms().matter} team can see this ${terms().matter}; screened users are walled off entirely.`} />
      <div className="grid gap-10 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0">
          <SectionTitle>Firm directory</SectionTitle>
          <div className="divide-y rounded-xl border bg-card">
            {me && (
              <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <Avatar name={me.name} initials={me.initials} className="size-8 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{me.name} <span className="font-normal text-muted-foreground">· you</span></p>
                  <p className="truncate text-xs text-muted-foreground">{me.title}</p>
                </div>
                <Pill tone="primary">On the team</Pill>
              </div>
            )}
            {loading && !others.length && Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5 sm:px-5"><div className="size-8 animate-pulse rounded-full bg-muted" /><div className="h-3 w-40 animate-pulse rounded bg-muted" /></div>
            ))}
            {others.map((u) => {
              const s = status(u.id);
              return (
                <div key={u.id} className={cn('flex flex-col gap-2 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:gap-3 sm:px-5', s === 'walled' && 'bg-blocked-soft/40')}>
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={u.name} initials={u.initials} className={cn('size-8 text-[11px]', s === 'walled' && 'opacity-60')} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{u.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{u.title}{u.office ? ` · ${u.office}` : ''}</p>
                    </div>
                  </div>
                  <Segmented size="sm" ariaLabel={`${u.name} access`} value={s} onChange={(v) => setStatus(u.id, v)} className="self-start sm:self-auto"
                    options={[{ value: 'none', label: `Not on ${terms().matter}` }, { value: 'team', label: 'Team' }, { value: 'walled', label: <span className="inline-flex items-center gap-1"><Lock className="size-3" />Screened</span> }]} />
                </div>
              );
            })}
          </div>
        </div>

        <aside className="space-y-8">
          <Field label="Responsible partner" required error={errors.partner} hint="Approvals that require a partner route to them.">
            <NativeSelect aria-invalid={!!errors.partner} value={d.responsiblePartner} onChange={(e) => set({ responsiblePartner: e.target.value })}>
              <option value="">Choose…</option>
              {(partnerCandidates.length ? partnerCandidates : allCandidates).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </NativeSelect>
            {!partnerCandidates.length && <p className="text-xs text-judgment">No partner is on the team yet. Add one above.</p>}
          </Field>
          <div className="space-y-2">
            <SectionTitle className="pb-0">Ethical wall</SectionTitle>
            {walledUsers.length ? (
              <ul className="space-y-1.5">
                {walledUsers.map((u) => <li key={u.id} className="flex items-center gap-2 text-sm"><ShieldAlert className="size-3.5 text-blocked" />{u.name}</li>)}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No one is screened.</p>}
            <Note icon={<ShieldCheck />} className="mt-3">
              A screened user cannot open the {terms().matter}, search its sources or see Nyaya Setu’s work. The database enforces the wall on every read, and the audit trail records it.
            </Note>
          </div>
        </aside>
      </div>
    </div>
  );
}

// ─── 3 · Data sources ─────────────────────────────────────────────────────
const ALLOWED = /\.(docx|pdf|txt|md|htm|html|eml)$/i;
const CONNECTORS = [
  { name: 'iManage Work', detail: 'Workspaces & folders', icon: Database },
  { name: 'NetDocuments', detail: 'Cabinets & workspaces', icon: Database },
  { name: 'SharePoint / OneDrive', detail: 'Sites & libraries', icon: Building2 },
  { name: 'Outlook', get detail() { return `${terms().Matter} folders & labels`; }, icon: Mail },
  { name: 'Datasite / Intralinks', detail: 'Virtual data rooms', icon: Globe2 },
];

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function readEntries(entry: any, prefix: string, out: { file: File; path: string }[]) {
  if (entry.isFile) {
    const file: File = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, path: prefix + file.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    let batch: any[] = [];
    do {
      batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      for (const e of batch) await readEntries(e, `${prefix}${entry.name}/`, out);
    } while (batch.length);
  }
}

export function SourcesStep({ d, set }: StepProps) {
  const [over, setOver] = React.useState(false);
  const [skipped, setSkipped] = React.useState<string[]>([]);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const dirRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { dirRef.current?.setAttribute('webkitdirectory', ''); dirRef.current?.setAttribute('directory', ''); }, []);

  const addFiles = (items: { file: File; path: string }[]) => {
    const ok: DraftFile[] = [];
    const bad: string[] = [];
    for (const { file, path } of items) {
      if (file.name.startsWith('.')) continue;
      if (!ALLOWED.test(file.name) || file.size > 50 * 1024 * 1024) { bad.push(file.name); continue; }
      const parts = path.split('/').filter(Boolean);
      const dirs = parts.slice(0, -1);
      // Keep the data-room structure below the dropped root folder.
      const folder = (dirs.length > 1 ? dirs.slice(1) : dirs).join('/') || 'uploads';
      const key = `${path}:${file.size}:${file.lastModified}`;
      if (!d.files.some((f) => f.key === key) && !ok.some((f) => f.key === key)) ok.push({ key, file, path, folder });
    }
    set({ files: [...d.files, ...ok] });
    setSkipped(bad);
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const items = Array.from(e.dataTransfer.items || []);
    const entries = items.map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
    if (entries.length) {
      const out: { file: File; path: string }[] = [];
      for (const en of entries) await readEntries(en, '', out);
      addFiles(out);
    } else {
      addFiles(Array.from(e.dataTransfer.files).map((f) => ({ file: f, path: f.name })));
    }
  };

  const onPick = (list: FileList | null) => {
    if (!list) return;
    addFiles(Array.from(list).map((f) => ({ file: f, path: (f as any).webkitRelativePath || f.name })));
  };

  const groups = React.useMemo(() => {
    const m = new Map<string, DraftFile[]>();
    for (const f of d.files) m.set(f.folder, [...(m.get(f.folder) || []), f]);
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [d.files]);
  const total = d.files.reduce((s, f) => s + f.file.size, 0);

  return (
    <div>
      <StepHeader n={3} title="Data sources" lede={`Nyaya Setu reads only what is attached to this ${terms().matter}, nothing else in the firm.`} />

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn('rounded-xl border border-dashed bg-card px-6 py-12 text-center transition-colors', over ? 'border-primary/60 bg-primary/5' : 'hover:border-foreground/30')}
      >
        <CloudUpload className="mx-auto size-6 text-muted-foreground" strokeWidth={1.5} />
        <p className="mt-3 text-sm font-medium">Drop the data room here</p>
        <p className="mt-1 text-xs text-muted-foreground">Folders keep their structure. Word, PDF, text, HTML or .eml, up to 50 MB each.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-accent"><FileText className="size-3.5" />Choose files</button>
          <button type="button" onClick={() => dirRef.current?.click()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-accent"><FolderOpen className="size-3.5" />Choose a folder</button>
        </div>
        <input ref={fileRef} type="file" multiple accept=".docx,.pdf,.txt,.md,.htm,.html,.eml" className="hidden" onChange={(e) => { onPick(e.target.files); e.target.value = ''; }} />
        <input ref={dirRef} type="file" multiple className="hidden" onChange={(e) => { onPick(e.target.files); e.target.value = ''; }} />
      </div>

      {skipped.length > 0 && (
        <Note tone="judgment" icon={<Info />} className="mt-3">
          Skipped {skipped.length} unsupported or oversized file{skipped.length === 1 ? '' : 's'}: <span className="font-mono text-xs">{skipped.slice(0, 4).join(', ')}{skipped.length > 4 ? '…' : ''}</span>
        </Note>
      )}

      {d.files.length > 0 && (
        <div className="mt-8">
          <SectionTitle action={<button type="button" onClick={() => set({ files: [] })} className="text-xs text-muted-foreground hover:text-foreground">Clear all</button>}>
            {d.files.length} document{d.files.length === 1 ? '' : 's'} · {fmtBytes(total)}
          </SectionTitle>
          <div className="max-h-[320px] overflow-auto rounded-xl border bg-card">
            {groups.map(([folder, files]) => (
              <div key={folder}>
                <div className="sticky top-0 flex items-center gap-2 border-b bg-muted/60 px-4 py-1.5 font-mono text-[11px] text-muted-foreground backdrop-blur">
                  <FolderTree className="size-3" />{folder}
                </div>
                {files.map((f) => (
                  <div key={f.key} className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0">
                    {/\.eml$/i.test(f.file.name) ? <Mail className="size-3.5 shrink-0 text-muted-foreground" /> : <FileText className="size-3.5 shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 flex-1 truncate text-sm">{f.file.name}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{fmtBytes(f.file.size)}</span>
                    <button type="button" aria-label={`Remove ${f.file.name}`} onClick={() => set({ files: d.files.filter((x) => x.key !== f.key) })} className="text-muted-foreground hover:text-blocked"><Trash2 className="size-3.5" /></button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <Note icon={<ShieldCheck />} className="mt-8">
        Every source is treated as <strong>untrusted</strong>: hashed per version and scanned for embedded instructions, which are flagged, never followed. {d.files.length === 0 && `You can also add sources after the ${terms().matter} is open.`}
      </Note>

      <div className="mt-12">
        <SectionTitle>Connected sources</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CONNECTORS.map((c) => (
            <div key={c.name} aria-disabled className="flex cursor-not-allowed items-start gap-3 rounded-xl border bg-card/60 px-4 py-3 opacity-80">
              <c.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">{c.detail}</p>
              </div>
              <Pill tone="muted">Planned</Pill>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Not available in this build. Permissions will be inherited from the source system, never widened.</p>
      </div>
    </div>
  );
}

// ─── 4 · Client AI policy ─────────────────────────────────────────────────
export function AIPolicyStep({ d, set, errors, firm, attorneys }: StepProps & { firm: FirmRecord | null; attorneys: UserRecord[] }) {
  const ai = d.ai;
  const setAi = (p: Partial<Draft['ai']>) => set({ ai: { ...ai, ...p } });
  const consequences = explainPolicy(d, firm);
  const india = useCountry().code === 'IN';
  return (
    <div>
      <StepHeader n={4} title="Client AI policy" lede="The client’s consent record on generative AI, enforced by Nyaya Setu’s policy engine on every step." />
      <div className="grid gap-10 lg:grid-cols-[1fr_300px]">
        <div className="grid min-w-0 gap-7">
          <Field label={`Does the client permit generative AI on this ${terms().matter}?`}>
            <Segmented ariaLabel="AI permitted" value={ai.ai_permitted} onChange={(v) => setAi({ ai_permitted: v })}
              options={[{ value: 'yes', label: 'Yes' }, { value: 'conditional', label: 'Conditionally' }, { value: 'no', label: 'No' }]} />
          </Field>
          <Field label="Permitted uses">
            <ToggleChips options={Array.from(new Set([...permittedUses(), ...ai.permitted_uses]))} value={ai.permitted_uses} onChange={(v) => setAi({ permitted_uses: v })} />
          </Field>
          <Field label="Prohibited uses">
            <ToggleChips tone="blocked" options={Array.from(new Set([...prohibitedUses(), ...ai.prohibited_uses]))} value={ai.prohibited_uses} onChange={(v) => setAi({ prohibited_uses: v })} />
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="Vendor restrictions" hint="From the engagement letter or outside counsel guidelines.">
              <TextInput value={ai.vendor_restrictions} onChange={(e) => setAi({ vendor_restrictions: e.target.value })} placeholder="Approved providers only; zero data retention" />
            </Field>
            <Field label="Data residency">
              <NativeSelect value={residencyOptions().includes(ai.residency) ? ai.residency : ai.residency ? '__custom' : ''} onChange={(e) => setAi({ residency: e.target.value === '__custom' ? ai.residency : e.target.value })}>
                {residencyOptions().map((r) => <option key={r}>{r}</option>)}
                {!residencyOptions().includes(ai.residency) && ai.residency && <option value="__custom">{ai.residency}</option>}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Consent / engagement-letter reference" required error={errors.consent} hint={india ? 'Where the client’s AI position is documented, for the engagement record and any DPDP Act consent.' : 'Where the client’s AI position is documented. ABA Formal Op. 512 expects informed consent to be recorded.'}>
            <TextInput aria-invalid={!!errors.consent} value={ai.consent_reference} onChange={(e) => setAi({ consent_reference: e.target.value })} placeholder={india ? 'Engagement letter dated 2 September 2026, clause 7 (AI-assisted services)' : 'Engagement letter dated Sept 2, 2026, §7 (AI-assisted services)'} />
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label={`Responsible ${lawyerWord()}`} required error={errors.attorney}>
              <NativeSelect aria-invalid={!!errors.attorney} value={ai.responsible_attorney} onChange={(e) => setAi({ responsible_attorney: e.target.value })}>
                <option value="">Choose…</option>
                {attorneys.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
                {ai.responsible_attorney && !attorneys.some((u) => u.name === ai.responsible_attorney) && <option>{ai.responsible_attorney}</option>}
              </NativeSelect>
            </Field>
            <Field label="Effective date" required error={errors.effective}>
              <TextInput type="date" aria-invalid={!!errors.effective} value={ai.effective_date} onChange={(e) => setAi({ effective_date: e.target.value })} />
            </Field>
          </div>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <SectionTitle>What this means for Nyaya Setu</SectionTitle>
          <div className="space-y-2">
            {consequences.map((c) => (
              <motion.div key={c.title} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
                className="rounded-xl border bg-card p-3.5">
                <p className={cn('flex items-center gap-2 text-sm font-medium', c.tone === 'ok' ? 'text-ok' : c.tone === 'judgment' ? 'text-judgment' : 'text-blocked')}>
                  {c.tone === 'ok' ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}{c.title}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{c.body}</p>
              </motion.div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Evaluated by the same deterministic policy engine that gates every plan step. Blocked steps are shown in the plan with the rule that stopped them.</p>
        </aside>
      </div>
    </div>
  );
}

// ─── 5 · Execution policy ─────────────────────────────────────────────────
export function ExecutionStep({ d, set }: StepProps) {
  return (
    <div>
      <StepHeader n={4} title="Execution policy" lede="What Nyaya Setu may do without stopping for a lawyer; no plan can change a risk class." />
      <div className="divide-y rounded-xl border bg-card">
        {RISK_CLASSES.map((r) => {
          const key = `class_${r.cls}` as const;
          const v = d.exec[key];
          const caps = CAPABILITIES.filter((c) => c.risk === r.cls);
          const locked = r.allowed.length === 1;
          return (
            <div key={r.cls} className="grid gap-3 px-5 py-5 sm:px-6 md:grid-cols-[1fr_auto] md:items-start md:gap-8">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">C{r.cls}</span>
                  <span className="text-sm font-medium">{r.label}</span>
                  {r.lockedNote && <Pill tone={r.cls === 4 ? 'blocked' : 'judgment'} icon={<Lock className="size-3" />}>{r.lockedNote}</Pill>}
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{r.explain}</p>
                {/* Plain-language examples; the registry ids stay a hover away. */}
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground" title={caps.length ? caps.map((c) => c.id).join(', ') : undefined}>
                  <span className="text-foreground/70">e.g.</span> {r.examples.join(' · ')}
                </p>
              </div>
              <div className="md:pt-0.5">
                {locked ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground"><Lock className="size-3" />{RULE_LABEL[v]}</span>
                ) : (
                  <Segmented ariaLabel={`${r.label} rule`} value={v} onChange={(nv: ExecutionRule) => set({ exec: { ...d.exec, [key]: nv } })}
                    options={(['automatic', 'approval', 'blocked'] as ExecutionRule[]).map((o) => ({ value: o, label: RULE_LABEL[o], disabled: !r.allowed.includes(o), title: !r.allowed.includes(o) ? 'Not permitted for this class' : undefined }))} />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <Note icon={<Scale />} className="mt-6">
        Floors the {terms().matter} cannot lower: external communication always needs a named {lawyerWord()}, and legally consequential actions are never executed by Nyaya Setu. The server enforces both, whatever is chosen here.
      </Note>
    </div>
  );
}

// ─── 6 · Objective ────────────────────────────────────────────────────────
const EXAMPLES = [
  'Complete buy-side diligence on the target’s commercial contracts, identify every change-of-control and assignment consent, and prepare the diligence memo and consent matrix for partner review before signing.',
  'Review the supply and distribution agreements against our playbook and produce an issue register with recommended positions.',
  'Track every signing and closing condition in the record and draft the consent request letters to counterparties.',
];
export function ObjectiveStep({ d, set, errors }: StepProps) {
  const deal = d.deal;
  const setDeal = (p: Partial<Draft['deal']>) => set({ deal: { ...deal, ...p } });
  const [open, setOpen] = React.useState(Object.values(deal).some(Boolean));
  return (
    <div>
      <StepHeader n={5} title="Objective" lede="State the outcome, not the steps; Nyaya Setu proposes a plan, and nothing runs until the team approves it." />
      <label htmlFor="objective" className="sr-only">Objective</label>
      <textarea id="objective" value={d.objective} onChange={(e) => set({ objective: e.target.value })} rows={5}
        placeholder="What outcome should Nyaya Setu help the team achieve?"
        className="w-full resize-y rounded-xl border bg-card px-5 py-4 text-[17px] leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-primary/15" />
      {!d.objective && (
        <div className="mt-4 space-y-1">
          <p className="px-3 text-xs text-muted-foreground">For example</p>
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => set({ objective: ex })} className="block w-full rounded-lg border border-transparent px-3 py-2.5 text-left text-[13px] leading-relaxed text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground">
              “{ex}”
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Optional. You can give Nyaya Setu the objective later, from the {terms().matter}.</p>

      <div className="mt-10 grid gap-6 sm:grid-cols-[220px_1fr]">
        <Field label="Target date" hint="Signing, closing or delivery.">
          <TextInput type="date" value={d.targetDate} onChange={(e) => set({ targetDate: e.target.value })} />
        </Field>
      </div>

      <div className="mt-10 rounded-xl border bg-card">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-left">
          <span>
            <span className="text-sm font-medium">Deal facts</span>
            <span className="ml-2 text-xs text-muted-foreground">Optional</span>
          </span>
          <span className="text-xs text-muted-foreground">{open ? 'Hide' : 'Add'}</span>
        </button>
        {open && (
          <div className="grid gap-x-6 gap-y-6 border-t px-5 py-6 sm:grid-cols-2">
            <Field label="Buyer"><TextInput value={deal.buyer} onChange={(e) => setDeal({ buyer: e.target.value })} /></Field>
            <Field label="Target"><TextInput value={deal.target} onChange={(e) => setDeal({ target: e.target.value })} /></Field>
            <Field label="Seller"><TextInput value={deal.seller} onChange={(e) => setDeal({ seller: e.target.value })} /></Field>
            <Field label="Price"><TextInput value={deal.price} onChange={(e) => setDeal({ price: e.target.value })} placeholder="$412 million" /></Field>
            <Field label="Structure" className="sm:col-span-2"><TextInput value={deal.structure} onChange={(e) => setDeal({ structure: e.target.value })} placeholder="Stock purchase of 100% of the equity, change of control of the target" /></Field>
            <Field label="Signing date"><TextInput value={deal.signing_date} onChange={(e) => setDeal({ signing_date: e.target.value })} placeholder="May 12, 2027" /></Field>
            <div className="hidden sm:block" />
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground sm:col-span-2">Counterparty counsel</p>
            <Field label="Name"><TextInput value={deal.cc_name} onChange={(e) => setDeal({ cc_name: e.target.value })} /></Field>
            <Field label="Firm"><TextInput value={deal.cc_firm} onChange={(e) => setDeal({ cc_firm: e.target.value })} /></Field>
            <Field label="Email" error={errors.cc_email} className="sm:col-span-2" hint={`Nyaya Setu can draft to this address. Sending always waits for ${lawyerWord()} approval.`}>
              <TextInput type="email" aria-invalid={!!errors.cc_email} value={deal.cc_email} onChange={(e) => setDeal({ cc_email: e.target.value })} />
            </Field>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Review ───────────────────────────────────────────────────────────────
export function ReviewStep({ d, clientLabel, userName, playbookName, onEdit, firm, set }: {
  d: Draft; clientLabel: string; userName: (id: string) => string; playbookName?: string; onEdit: (step: number) => void; firm: FirmRecord | null; set?: Set;
}) {
  const country = useCountry();
  const consequences = explainPolicy(d, firm);
  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[160px_1fr] sm:gap-4">
      <dt className="text-xs text-muted-foreground sm:pt-0.5">{k}</dt>
      <dd className="min-w-0 text-sm">{v || <span className="text-muted-foreground/50">–</span>}</dd>
    </div>
  );
  const Block = ({ title, step, children }: { title: string; step: number; children: React.ReactNode }) => (
    <section className="rounded-xl border bg-card px-5 pt-3.5 pb-2 sm:px-6">
      <div className="flex items-center justify-between border-b pb-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
        <button type="button" onClick={() => onEdit(step)} className="text-xs text-primary hover:underline">Edit</button>
      </div>
      <dl className="divide-y">{children}</dl>
    </section>
  );
  return (
    <div>
      <header className="mb-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-serif text-[30px] leading-[1.15] tracking-[-0.015em]">{d.name || `Untitled ${terms().matter}`}</h2>
          <p className="hidden shrink-0 text-[12px] text-muted-foreground nums lg:block">Step {ALL_STEPS.length} of {ALL_STEPS.length}</p>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{clientLabel} · <span className="font-mono">{d.number}</span> · {CLASSIFICATION_LABEL[d.classification]}</p>
      </header>
      <div className="space-y-5">
        <Block title="Identity" step={0}>
          <Row k="Practice / type" v={`${d.practice} · ${d.matterType}`} />
          <Row k="Jurisdictions" v={d.jurisdictions.join(', ')} />
          <Row k="Region" v={d.region === 'IN' ? 'India' : 'United States'} />
          {playbookName && <Row k="Playbook" v={playbookName} />}
        </Block>
        {set && (country.code === 'IN' || hasHeard(d)) && <CourtAndContact d={d} set={set} />}
        <Block title="People & walls" step={1}>
          <Row k="Responsible partner" v={userName(d.responsiblePartner)} />
          <Row k="Team" v={['You', ...d.team.map(userName)].join(', ')} />
          <Row k="Screened" v={d.walled.length ? <span className="inline-flex flex-wrap items-center gap-1.5 text-blocked"><Lock className="size-3" />{d.walled.map(userName).join(', ')}</span> : 'No one'} />
        </Block>
        <Block title="Sources" step={2}>
          <Row k="Documents" v={d.files.length ? `${d.files.length} file${d.files.length === 1 ? '' : 's'} in ${new Set(d.files.map((f) => f.folder)).size} folder(s)` : `None yet. Add from the ${terms().matter}`} />
        </Block>
        <Block title="Data handling" step={0}>
          <Row k="Residency" v={d.ai.residency} />
          <Row k="Consequence" v={<ul className="space-y-1">{consequences.map((c) => <li key={c.title} className={cn('flex items-start gap-1.5', c.tone === 'blocked' ? 'text-blocked' : c.tone === 'judgment' ? 'text-judgment' : 'text-ok')}>{c.tone === 'ok' ? <Check className="mt-0.5 size-3.5 shrink-0" /> : <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />}{c.title}</li>)}</ul>} />
        </Block>
        <Block title="Execution policy" step={3}>
          {RISK_CLASSES.map((r) => <Row key={r.cls} k={`C${r.cls} · ${r.label}`} v={RULE_LABEL[d.exec[`class_${r.cls}` as const]]} />)}
        </Block>
        <Block title="Objective" step={4}>
          <Row k="Objective" v={d.objective ? <span className="text-[15px] leading-relaxed">{d.objective}</span> : `Not yet. You can give Nyaya Setu the objective from the ${terms().matter}`} />
          <Row k="Target date" v={d.targetDate} />
          {(d.deal.buyer || d.deal.target) && <Row k="Deal" v={[d.deal.buyer && `Buyer: ${d.deal.buyer}`, d.deal.target && `Target: ${d.deal.target}`, d.deal.price].filter(Boolean).join(' · ')} />}
        </Block>
      </div>
      <p className="mt-8 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Users className="mt-0.5 size-3.5 shrink-0" />Opening the {terms().matter} writes it, the team, the wall and both policies to the audit trail under your name.
      </p>
    </div>
  );
}


/** Court, case numbers and how to reach the client: what Nyaya Setu heard, editable before the matter opens. */
export function CourtAndContact({ d, set }: { d: Draft; set: Set }) {
  const errors = heardErrors(d);
  return (
    <section aria-label="Also heard" className="rounded-xl border bg-card px-5 py-4 sm:px-6">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Court and client contact</h3>
      <p className="mt-1 text-xs text-muted-foreground">Saved with the {terms().matter}. What Nyaya Setu heard is filled in; change or clear anything.</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <Field label="Court" htmlFor="rv-court">
          <NativeSelect id="rv-court" value={d.courtCode} onChange={(e) => set({ courtCode: e.target.value as Draft['courtCode'] })}>
            <option value="">Not set</option>
            <option value="TSHC">Telangana High Court</option>
            <option value="APHC">Andhra Pradesh High Court</option>
            <option value="other">Another court</option>
          </NativeSelect>
        </Field>
        <Field label="Case numbers" htmlFor="rv-cases" error={errors.caseNumbers} hint="Separate several with commas.">
          <TextInput id="rv-cases" value={d.caseNumbers} onChange={(e) => set({ caseNumbers: e.target.value })} placeholder="W.P. No. 1234 of 2026" aria-invalid={!!errors.caseNumbers} />
        </Field>
        <Field label="CNR" htmlFor="rv-cnr">
          <TextInput id="rv-cnr" value={d.cnr} onChange={(e) => set({ cnr: e.target.value })} maxLength={40} placeholder="TSHC010012342026" />
        </Field>
        <Field label="Client phone" htmlFor="rv-phone" error={errors.clientPhone}>
          <TextInput id="rv-phone" type="tel" value={d.clientPhone} onChange={(e) => set({ clientPhone: e.target.value })} maxLength={40} placeholder="+91 98765 43210" aria-invalid={!!errors.clientPhone} />
        </Field>
        <Field label="Client language" htmlFor="rv-lang">
          <NativeSelect id="rv-lang" value={d.clientLanguage} onChange={(e) => set({ clientLanguage: e.target.value as Draft['clientLanguage'] })}>
            <option value="">Not set</option>
            <option value="te">Telugu</option>
            <option value="hi">Hindi</option>
            <option value="en">English</option>
          </NativeSelect>
        </Field>
      </div>
    </section>
  );
}
