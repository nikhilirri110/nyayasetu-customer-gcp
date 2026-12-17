'use client';
// The Word task pane: Review · Redline · Ask · Draft · Save.
import * as React from 'react';
import { FileUp, MessageCircleQuestion, PenLine, ScanSearch, WandSparkles } from 'lucide-react';
import { PaneHeader, TabBar, type TabDef } from '../kit';
import { addinFetch, useSession } from '../session';
import { createPreviewStore, officeWord, previewWord } from '../office';
import { PreviewDocument } from '../preview-canvas';
import { PaneFrame } from '../frame';
import { ReviewTab } from './review';
import { RedlineTab } from './redline';
import { AskTab } from './ask';
import { DraftTab } from './draft';
import { SaveTab } from './save';
import { terms } from '@/lib/os/country';

type Tab = 'review' | 'redline' | 'ask' | 'draft' | 'save';
const TABS: TabDef<Tab>[] = [
  { id: 'review', label: 'Review', icon: ScanSearch },
  { id: 'redline', label: 'Redline', icon: PenLine },
  { id: 'ask', label: 'Ask', icon: MessageCircleQuestion },
  { id: 'draft', label: 'Draft', icon: WandSparkles },
  { id: 'save', label: 'Save', icon: FileUp },
];

export function WordPane({ preview }: { preview: boolean }) {
  const { session, matterId } = useSession();
  const [tab, setTab] = React.useState<Tab>('review');
  const store = React.useMemo(() => createPreviewStore(), []);
  const doc = React.useMemo(() => (preview ? previewWord(store) : officeWord()), [preview, store]);

  // Preview: load a real document from the selected matter (or the first
  // matter that has one).
  const candidates = React.useMemo(() => (matterId ? [matterId] : (session?.matters || []).map((m) => m.id)), [matterId, session?.matters]);
  const loadSample = React.useCallback(async (source?: string) => {
    if (!preview || !candidates.length) return;
    store.set({ status: 'loading', edits: [], comments: [], highlight: null, selectionText: '', cursor: null });
    let last = `No ${terms().matter} has an indexed document yet`;
    for (const m of candidates) {
      try {
        const r = await addinFetch<{ source: string; title: string; text: string; sources: { id: string; title: string }[] }>(
          `/sample?matter=${m}${source ? `&source=${source}` : ''}`,
        );
        store.set({ status: 'ready', title: r.title, text: r.text, source: r.source, sources: r.sources });
        return;
      } catch (e: any) { last = e.message; }
    }
    store.set({ status: 'error', error: last });
  }, [preview, candidates, store]);
  React.useEffect(() => { loadSample(); }, [loadSample]);

  return (
    <PaneFrame preview={preview} canvas={<PreviewDocument store={store} onPick={(id) => loadSample(id)} />}>
      <PaneHeader preview={preview} hostLabel="Word">
        <TabBar tabs={TABS} value={tab} onChange={setTab} />
      </PaneHeader>
      {TABS.map((t) => (
        <div key={t.id} hidden={tab !== t.id}>
          {t.id === 'review' && <ReviewTab doc={doc} />}
          {t.id === 'redline' && <RedlineTab doc={doc} />}
          {t.id === 'ask' && <AskTab doc={doc} />}
          {t.id === 'draft' && <DraftTab doc={doc} />}
          {t.id === 'save' && <SaveTab doc={doc} />}
        </div>
      ))}
    </PaneFrame>
  );
}
