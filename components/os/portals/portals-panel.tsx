'use client';
// Matter, Court tab: Court portals (spec section 10). The portals for the
// matter's court; "Check case status" (read only: Nyaya Setu fills the case number,
// the advocate solves any CAPTCHA, what it reads comes back as suggested
// journey events) and "File online" (Nyaya Setu fills what it can and stops for
// codes, eSign, CAPTCHA and before every submit, upload, payment or agreement,
// each with an acknowledgement). While a session runs, the live view, the step
// log and anything Nyaya Setu waits for are right here.
import * as React from 'react';
import { ExternalLink, FileUp, Landmark, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList, useUser } from '@/lib/os/hooks';
import type { IdentityUser } from '@/components/os/round2-types';
import { Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useMatter } from '@/components/os/matter/data';
import { useCockpitNav } from '@/components/os/matter/nav';
import { useBrowserOn } from '@/components/os/features';
import { LiveView, type LiveViewHandle } from '@/components/os/browser/live-view';
import { LIVE, STATUS, TaskPanel, type BrowserTask } from '@/components/os/browser/workspace';
import { osCall, callError } from '@/components/os/round2-api';
import { NEED_LABEL, portalsFor, type PortalAction, type PortalInfo } from './portals';
import { terms } from '@/lib/os/country';

export function PortalsPanel() {
  const { matter } = useMatter();
  const user = useUser() as IdentityUser | null;
  const browserOn = useBrowserOn();
  const nav = useCockpitNav();
  const tasks = useLiveList<BrowserTask>('browser_tasks', { filter: matter ? `matter = "${matter.id}"` : '', sort: '-created', limit: 10, enabled: !!matter && browserOn });
  const live = tasks.items.find((t) => LIVE.has(t.status)) || null;
  const picked = nav.params.get('task');
  const shown = live || tasks.items.find((t) => t.id === picked) || null;
  const view = React.useRef<LiveViewHandle>(null);
  const [filing, setFiling] = React.useState<PortalInfo | null>(null);
  const [busy, setBusy] = React.useState('');
  if (!matter) return null;
  const portals = portalsFor(matter.court_code, user?.courts || []);
  const hasCase = !!(matter.case_numbers?.length || matter.cnr);

  const start = async (p: PortalInfo, action: PortalAction, documents?: string[]) => {
    setBusy(`${p.id}:${action}`);
    const r = await osCall<{ browser_task?: string }>(`/matters/${matter.id}/portal`, { json: { portal: p.id, action, ...(documents?.length ? { documents } : {}) } });
    setBusy('');
    if (!r.ok) { toast.error(callError(r)); return; }
    setFiling(null);
    if (r.data?.browser_task) nav.go({ task: r.data.browser_task }, false);
    toast.success(action === 'status' ? 'Nyaya Setu is opening the case status page' : 'Nyaya Setu is opening the e-filing portal', { description: 'It stops for you at any CAPTCHA or code, and before anything is submitted.' });
  };

  return (
    <section id="portals" className="scroll-mt-32">
      <SectionTitle><span className="inline-flex items-center gap-2"><Landmark className="size-3.5" />Court portals</span></SectionTitle>
      <ul className="divide-y divide-line rounded-xl border bg-card">
        {portals.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-medium">{p.name}</p>
              <p className="text-[12.5px] text-muted-foreground">{p.note}</p>
              {p.needs.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{p.needs.map((n) => <Pill key={n}>{NEED_LABEL[n]}</Pill>)}</div>}
            </div>
            <div className="flex shrink-0 flex-wrap gap-1.5">
              {browserOn && p.actions.includes('status') && (
                <Button size="sm" variant="outline" onClick={() => start(p, 'status')} disabled={!!busy || !!live || !hasCase} title={hasCase ? undefined : 'Add the case number first'}>
                  {busy === `${p.id}:status` ? <Loader2 className="animate-spin" /> : <Search />}Check case status
                </Button>
              )}
              {browserOn && p.actions.includes('file') && (
                <Button size="sm" variant="outline" onClick={() => setFiling(filing?.id === p.id ? null : p)} disabled={!!busy || !!live}><FileUp />File online</Button>
              )}
              <a href={p.site} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="ghost" tabIndex={-1}><ExternalLink />Open the site</Button></a>
            </div>
            {filing?.id === p.id && <FilePicker busy={busy === `${p.id}:file`} onCancel={() => setFiling(null)} onStart={(docs) => start(p, 'file', docs)} />}
          </li>
        ))}
      </ul>
      {!browserOn && <p className="mt-2 text-[12.5px] text-muted-foreground">Nyaya Setu&apos;s browser is off here, so it cannot open these for you. An admin can turn it on in Admin, Model governance.</p>}
      {browserOn && !hasCase && <p className="mt-2 text-[12.5px] text-muted-foreground">Add the case number above so Nyaya Setu can look up its status.</p>}
      {user?.portal_mobile && <p className="mt-2 text-[12.5px] text-muted-foreground">Portal codes go to {user.portal_mobile}.</p>}

      {browserOn && shown && (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          {LIVE.has(shown.status) ? <LiveView ref={view} matter={matter.id} /> : (
            <p className="rounded-xl border bg-card px-4 py-3 text-[13px] text-muted-foreground">Last session: {STATUS[shown.status]}. {shown.goal}</p>
          )}
          <TaskPanel task={shown} view={view} />
        </div>
      )}
    </section>
  );
}

function FilePicker({ busy, onCancel, onStart }: { busy: boolean; onCancel: () => void; onStart: (docs: string[]) => void }) {
  const { sources } = useMatter();
  const current = sources.filter((s) => !sources.some((o) => o.supersedes === s.id) && s.file);
  const [picked, setPicked] = React.useState<string[]>([]);
  return (
    <div className="w-full rounded-xl border bg-background p-3 sm:basis-full">
      <p className="text-[13px] font-medium">Documents to file</p>
      <p className="text-[12px] text-muted-foreground">Nyaya Setu attaches these. You see each one again before anything is uploaded.</p>
      {current.length ? (
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
          {current.map((s) => (
            <li key={s.id}>
              <label className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-muted/50', picked.includes(s.id) && 'bg-accent-soft')}>
                <input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                {s.pages ? <span className="text-[11.5px] text-muted-foreground nums">{s.pages} pp</span> : null}
              </label>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-[12.5px] text-muted-foreground">No documents on this {terms().matter} yet.</p>}
      <div className="mt-2 flex gap-2">
        <Button size="sm" onClick={() => onStart(picked)} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Start filing</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
