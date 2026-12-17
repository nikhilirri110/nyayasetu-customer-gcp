import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The matter screens of round 2, rendered with stand-in data: what PocketBase
// would return for the matter, its dates, its journey and its notes.
const h = vi.hoisted(() => ({
  lists: {} as Record<string, any[]>,
  errors: {} as Record<string, string>,
  matter: null as any,
  deadlines: [] as any[],
  params: new URLSearchParams(),
}));

vi.mock('@/lib/os/pb', () => ({ pb: () => ({ authStore: { token: 't', isValid: true, record: null, onChange: () => () => {} }, collection: () => ({}), files: { getToken: async () => '', getURL: () => '' } }), osApi: vi.fn(), currentUser: () => null }));
vi.mock('@/lib/os/hooks', () => ({
  useLiveList: (c: string) => ({ items: h.lists[c] || [], loading: false, error: h.errors[c] || null, reload: () => {} }),
  useLiveRecord: () => ({ record: null, loading: false, error: null }),
  useUser: () => ({ id: 'u1', name: 'Hemanth Kumar T', firm: 'f1', role: 'partner', timezone: 'Asia/Kolkata' }),
  useNow: () => Date.parse('2026-10-20T06:00:00Z'),
  useDirectory: () => ({ users: [], byId: () => undefined }),
}));
vi.mock('@/components/os/matter/data', () => ({
  useMatter: () => ({ id: 'm1', matter: h.matter, deadlines: h.deadlines, sources: [{ id: 's1', title: 'Writ petition', file: 'wp.pdf', pages: 12 }], userById: (id?: string) => (id === 'u1' ? { id: 'u1', name: 'Hemanth' } : undefined) }),
  MatterDataProvider: ({ children }: any) => children,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/matters/m1',
  useSearchParams: () => h.params,
}));
vi.mock('@/components/os/features', () => ({ useBrowserOn: () => true, useWorkflow: () => ({ loading: false, hearing_capture: true, closure_workflow: true }) }));
vi.mock('@/components/os/browser/live-view', () => ({ LiveView: React.forwardRef(() => <div>LIVE VIEW</div>) }));

import { JourneyTab, NextDateStrip } from '@/components/os/journey/journey-tab';
import { NotesTab } from '@/components/os/notes/notes-tab';
import { ClosingFlow } from '@/components/os/closing/closing-flow';
import { PortalsPanel } from '@/components/os/portals/portals-panel';

const base = { id: 'm1', name: 'Ravi Kumar v. State', created: '2026-09-01 10:00:00Z', court_code: 'TSHC', case_numbers: ['WP/1234/2026'], status: 'active' };

describe('journey', () => {
  it('shows the next date on top, the future and the past, and suggestions apart', () => {
    h.matter = base;
    h.deadlines = [{ id: 'd1', matter: 'm1', kind: 'hearing', status: 'open', due: '2026-10-24 00:00:00.000Z', title: 'Arguments', court_hall: 'COURT NO. 21', item_no: '14', origin: 'manual' }];
    h.lists = {
      matter_events: [
        { id: 'e1', matter: 'm1', date: '2026-10-10', kind: 'hearing_outcome', title: 'Adjourned', status: 'confirmed', source: 'lawyer', actor: 'u1', data: { outcomes: ['adjourned'] } },
        { id: 'e2', matter: 'm1', date: '2026-10-18', kind: 'adjourned_suggested', title: "Not in today's final list: possibly adjourned. Confirm?", status: 'suggested', source: 'causelist' },
        { id: 'e3', matter: 'm1', date: '2026-10-24', kind: 'hearing_listed', title: 'Listed for arguments', status: 'confirmed', source: 'causelist' },
      ],
    };
    const out = renderToStaticMarkup(<JourneyTab />);
    expect(out).toContain('Next: 24 Oct, Court Hall 21, item 14');
    expect(out).toContain('Coming up');
    expect(out).toContain('October 2026');
    expect(out).toContain('Possibly adjourned');
    expect(out).toContain('>Confirm<');
    expect(out).toContain('>Dismiss<');
    expect(out).toContain('by Hemanth');
    expect(out).toContain('1 to confirm');
    expect(out.indexOf('Listed for arguments')).toBeLessThan(out.indexOf('Adjourned</p>'));
  });

  it('says there is no next date and stands in with the matter dates before the journey exists', () => {
    h.matter = base;
    h.deadlines = [];
    h.lists = { matter_events: [] };
    h.errors = { matter_events: 'Missing collection' };
    expect(renderToStaticMarkup(<NextDateStrip />)).toContain('No next date. Add it');
    const out = renderToStaticMarkup(<JourneyTab />);
    expect(out).toContain('Matter opened');
    expect(out).toContain('The full journey arrives with the next update');
    expect(out).not.toContain('>Add event<');
    h.errors = {};
  });
});

describe('notes', () => {
  it('lists pinned notes first with kinds, and earlier hearing notes as hearing notes', () => {
    h.matter = base;
    h.lists = {
      matter_notes: [
        { id: 'n1', matter: 'm1', kind: 'idea', title: 'Limitation point', body: 'Use **s. 5** of the Limitation Act', created: '2026-10-19 10:00:00Z', pinned: false, files: [] },
        { id: 'n2', matter: 'm1', kind: 'note', title: 'Client meeting', body: '- [x] collect originals', created: '2026-10-01 10:00:00Z', pinned: true, files: ['a.png'] },
        { id: 'n3', matter: 'm1', kind: 'note', title: 'Gone', body: '', created: '2026-10-02 10:00:00Z', deleted_at: '2026-10-03 10:00:00Z' },
      ],
      hearing_notes: [{ id: 'hn1', matter: 'm1', text: 'Adjourned to 24th.', held_on: '2026-10-10', status: 'extracted', extracted: { outcome: 'Adjourned' }, created: '2026-10-10' }],
    };
    const out = renderToStaticMarkup(<NotesTab />);
    expect(out.indexOf('Client meeting')).toBeLessThan(out.indexOf('Limitation point'));
    expect(out).toContain('Pinned to the journey');
    expect(out).toContain('Research idea');
    expect(out).toContain('Use s. 5 of the Limitation Act');
    expect(out).toContain('Hearing note');
    expect(out).toContain('Adjourned to 24th.');
    expect(out).not.toContain('Gone');
  });
});

describe('closing', () => {
  it('asks for the result first', () => {
    h.matter = base;
    h.deadlines = [];
    const out = renderToStaticMarkup(<ClosingFlow />);
    expect(out).toContain('Record the result');
    expect(out).toContain('Lok Adalat award');
    expect(out).toContain('Partly won');
  });

  it('after a loss: certified copy, remedies with both dates to confirm, advice and instruction', () => {
    h.matter = { ...base, outcome: { disposal: 'dismissed', result: 'lost', decided_on: '2026-10-15' }, certified_copy: { applied_on: '2026-10-16' } };
    h.deadlines = [
      { id: 's', matter: 'm1', kind: 'filing', status: 'open', due: '2026-11-14', title: 'Writ appeal (safe date)', origin: 'closing', rule: 'wa', confirmed: false },
      { id: 'o', matter: 'm1', kind: 'filing', status: 'open', due: '2026-11-28', title: 'Writ appeal (outer date)', origin: 'closing', rule: 'wa', confirmed: false },
    ];
    const out = renderToStaticMarkup(<ClosingFlow />);
    expect(out).toContain('Decided on 15 Oct 2026: ');
    expect(out).toContain('Certified copy');
    expect(out).toContain('Writ appeal');
    expect(out).toContain('Safe date 14 Nov 2026 · Outer date 28 Nov 2026 (with copy time)');
    expect(out).toContain("Nyaya Setu&#x27;s calculation, check before relying on it");
    expect(out).toContain('Draft the advice');
    expect(out).toContain('Do not appeal');
    expect(out).not.toContain('Follow-ups');
  });

  it('after a win: the follow-ups to set up', () => {
    h.matter = { ...base, outcome: { disposal: 'allowed', result: 'won', decided_on: '2026-10-15' }, followups: [{ kind: 'caveat', status: 'open' }] };
    h.deadlines = [];
    const out = renderToStaticMarkup(<ClosingFlow />);
    expect(out).toContain('Follow-ups');
    expect(out).toContain('Caveat against an appeal');
    expect(out).toContain('Government compliance watch');
    expect(out).not.toContain('Remedies');
  });
});

describe('court portals', () => {
  it('lists the matter court portals with status and filing, and the live session', () => {
    h.matter = base;
    h.lists = { browser_tasks: [{ id: 't1', matter: 'm1', status: 'waiting', goal: 'Check case status WP/1234/2026', steps: [{ at: '2026-10-20T06:00:00Z', kind: 'action', text: 'Opened the status page' }], ask: { kind: 'ack', message: 'Nyaya Setu needs your OK to submit', at: '', ack: 'ackn00000000001', ack_kind: 'portal_submit' }, url: 'https://tshc.gov.in', created: '2026-10-20 06:00:00Z' }] };
    const out = renderToStaticMarkup(<PortalsPanel />);
    expect(out).toContain('Telangana High Court');
    expect(out).toContain('Check case status');
    expect(out).toContain('File online');
    expect(out).toContain('eFiling 3.0');
    expect(out).toContain('LIVE VIEW');
    expect(out).toContain('Opened the status page');
    expect(out).toContain('Review and acknowledge');
  });
});
