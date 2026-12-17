'use client';
// What is still missing once a conversation is filed: plain questions, each
// with why it matters, answered by the advocate here or by the client on a
// call Nyaya Setu makes.
import * as React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { SectionTitle } from '@/components/os/ui';
import { Btn } from '@/components/os/matter/bits';
import { TextInput } from '@/components/os/onboarding/fields';
import type { ConversationGap } from '@/lib/os/types-pilot';
import { useCountry } from '@/components/os/country';
import { answerGap } from './api';
import { ClientCallForm, ClientCallList } from './client-call';

/** "I know this": the advocate types the answer ({action: 'answer'}); the record updates live. */
function AnswerGap({ conversationId, gap }: { conversationId: string; gap: ConversationGap }) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs font-medium text-primary hover:underline">I know this</button>;
  const save = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try { await answerGap(conversationId, gap.id, text.trim()); setOpen(false); setText(''); }
    catch (e: any) { toast.error(e?.message || 'The answer was not saved'); }
    finally { setBusy(false); }
  };
  return (
    <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <TextInput aria-label={`Answer: ${gap.question}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} className="h-8" />
      <Btn type="submit" className="h-8 shrink-0" disabled={busy || !text.trim()}>{busy && <Loader2 className="animate-spin" />}Save</Btn>
      <Btn type="button" variant="ghost" className="h-8 shrink-0" onClick={() => setOpen(false)} disabled={busy}>Cancel</Btn>
    </form>
  );
}

export function GapsPanel({ conversationId, gaps, matterId, defaultPhone }: { conversationId: string; gaps: ConversationGap[]; matterId: string; defaultPhone?: string }) {
  const open = gaps.filter((g) => !g.answered);
  const answered = gaps.filter((g) => g.answered);
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(open.map((g) => g.id)));
  // A gap that appears later (Nyaya Setu re-reads) is asked by default too.
  const openIds = open.map((g) => g.id).join('|');
  const seen = React.useRef(new Set(open.map((g) => g.id)));
  React.useEffect(() => {
    const fresh = open.filter((g) => !seen.current.has(g.id)).map((g) => g.id);
    if (!fresh.length) return;
    fresh.forEach((id) => seen.current.add(id));
    setPicked((p) => new Set([...p, ...fresh]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openIds]);
  const asked = open.filter((g) => picked.has(g.id)).map((g) => g.id);
  // Nyaya Setu calls clients on the India site only (this release).
  const calls = useCountry().code === 'IN';

  return (
    <section aria-label="Still missing" className="space-y-4">
      <SectionTitle>Still missing</SectionTitle>
      {open.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Nothing required is missing.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {open.map((g) => (
            <li key={g.id} className="px-4 py-3">
              <label className="flex cursor-pointer gap-3">
                <input type="checkbox" className="mt-1 size-3.5 shrink-0 accent-[var(--primary)]" checked={picked.has(g.id)}
                  onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(g.id); else n.delete(g.id); return n; })} />
                <span className="min-w-0">
                  <span className="block text-[14px] leading-snug">{g.question}</span>
                  {g.why && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{g.why}</span>}
                </span>
              </label>
              <div className="pl-[26px]"><AnswerGap conversationId={conversationId} gap={g} /></div>
            </li>
          ))}
        </ul>
      )}

      {calls && open.length > 0 && (
        <div className="rounded-xl border bg-card p-4">
          <p className="mb-3 text-[14px] font-medium">Call the client to get these?</p>
          <ClientCallForm matterId={matterId} gapIds={asked} conversationId={conversationId} defaultPhone={defaultPhone} />
        </div>
      )}
      {calls && <ClientCallList matterId={matterId} />}

      {answered.length > 0 && (
        <div>
          <SectionTitle className="mt-2">Answered</SectionTitle>
          <ul className="space-y-2.5">
            {answered.map((g) => (
              <li key={g.id} className="flex gap-2.5 text-[13.5px]">
                <Check className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-muted-foreground">{g.question}</span>
                  <span className="block">{g.answer}</span>
                  {g.quote && <q className="mt-0.5 block text-xs italic text-muted-foreground">{g.quote}</q>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
