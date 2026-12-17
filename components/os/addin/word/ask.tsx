'use client';
// Ask: a question about this document, optionally grounded in the matter record.
import * as React from 'react';
import { CornerDownLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AuditLine, Btn, Chip, ErrorNote, fieldCls, pagesOf, Panel, plural, Segmented, Working } from '../kit';
import { addinFetch, useLisaCall, useSession } from '../session';
import { Answer, type Citation } from '../answer';
import type { DocAdapter } from '../office';
import { terms } from '@/lib/os/country';

interface AskResult { answer: string; citations: Citation[] }

const STARTERS = [
  'Does this contain a change-of-control or assignment restriction?',
  'What are the termination rights and notice periods?',
  'Summarise the liability caps and exclusions.',
];

export function AskTab({ doc }: { doc: DocAdapter }) {
  const { matter, matterId } = useSession();
  const call = useLisaCall<AskResult>();
  const [q, setQ] = React.useState('');
  const [asked, setAsked] = React.useState('');
  const [scope, setScope] = React.useState<'doc' | 'both'>('both');
  const [stages, setStages] = React.useState<string[]>([]);
  const useMatter = !!matterId && scope === 'both';

  async function go(question = q) {
    const text = question.trim();
    if (!text) return;
    const body = await doc.text();
    setAsked(text);
    setStages([
      ...(useMatter ? [`Searching the ${terms().matter} record…`] : []),
      `Reading ${plural(pagesOf(body), 'page')}…`,
      'Writing the answer…',
    ]);
    call.run((signal) => addinFetch<AskResult>('/ask', {
      method: 'POST', signal, json: { matter: useMatter ? matterId : undefined, question: text, text: body, surface: 'word' },
    }));
  }

  return (
    <Panel id="ask">
      <form onSubmit={(e) => { e.preventDefault(); go(); }} className="space-y-2.5">
        <div className="relative">
          <textarea
            aria-label="Question" rows={3} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }}
            placeholder="Ask about this document…"
            className={cn(fieldCls, 'resize-none py-2 pr-10 leading-snug')}
          />
          <Btn type="submit" tone="primary" size="sm" aria-label="Ask" disabled={call.busy || !q.trim()} className="absolute right-1.5 bottom-2 size-7 px-0"><CornerDownLeft /></Btn>
        </div>
        {matter && (
          <Segmented label="Sources" value={scope} onChange={setScope} options={[{ value: 'doc', label: 'This document' }, { value: 'both', label: `+ ${terms().Matter} record` }]} />
        )}
      </form>

      {!call.data && !call.busy && !call.error && (
        <div className="flex flex-wrap gap-1.5">
          {STARTERS.map((s) => <Chip key={s} onClick={() => { setQ(s); go(s); }} className="h-auto py-1 text-left whitespace-normal">{s}</Chip>)}
        </div>
      )}

      {call.busy && <Working stages={stages} startedAt={call.startedAt} onStop={call.stop} />}
      {call.error && <ErrorNote error={call.error} onRetry={() => go(asked)} />}
      {call.data && (
        <div>
          <p className="mb-3 font-serif text-[15px] leading-snug text-pretty">{asked}</p>
          <Answer content={call.data.answer} citations={call.data.citations} matter={useMatter ? matterId : undefined} />
          <AuditLine />
        </div>
      )}
    </Panel>
  );
}
