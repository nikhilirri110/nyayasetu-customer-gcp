import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The India site says "case" where the US site says "matter". A few key
// screens rendered on each site: the Today count line, the matter list's
// empty state, the matter header and the closing screen.
const h = vi.hoisted(() => ({
  lists: {} as Record<string, any[]>,
  matter: null as any,
  matters: [] as any[],
}));

vi.mock('@/lib/os/pb', () => ({ pb: () => ({ authStore: { token: 't', isValid: true, record: null, onChange: () => () => {} }, collection: () => ({}), filter: (s: string) => s, files: { getToken: async () => '', getURL: () => '' } }), osApi: vi.fn(), currentUser: () => null }));
vi.mock('@/lib/os/hooks', () => ({
  useLiveList: (c: string) => ({ items: h.lists[c] || [], loading: false, error: null, reload: () => {} }),
  useLiveRecord: () => ({ record: null, loading: false, error: null }),
  useUser: () => ({ id: 'u1', name: 'Asha Iyer', firm: 'f1', role: 'partner', timezone: 'Asia/Kolkata' }),
  useNow: () => Date.parse('2026-10-20T04:00:00Z'),
  useDirectory: () => ({ users: [], byId: () => undefined }),
}));
vi.mock('@/components/os/matter/data', () => ({
  useMatter: () => ({ id: 'm1', matter: h.matter, client: { id: 'c1', name: 'Ravi Kumar' }, plan: null, deadlines: [], sources: [], userById: () => ({ id: 'u1', name: 'Asha Iyer' }) }),
  MatterDataProvider: ({ children }: any) => children,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/today', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/os/features', () => ({ useBrowserOn: () => false, useFeatures: () => ({}), useWorkflow: () => ({ loading: false, hearing_capture: false, closure_workflow: true }) }));
vi.mock('@/components/os/shell/shell-data', () => ({
  useShellData: () => ({ matters: h.matters, mattersLoading: false, pending: [], pendingLoading: false, matterById: (id: string) => h.matters.find((m) => m.id === id), archivedIds: new Set<string>() }),
}));
vi.mock('@/components/os/shell/command', () => ({ useLisaCommand: () => ({ open: () => {} }) }));
// Cards that fetch on their own are not what this test is about.
vi.mock('@/components/os/today/workflow', () => ({ AtAGlance: () => null, BriefCard: () => null, TasksSection: () => null }));
vi.mock('@/components/os/today/court-card', () => ({ CourtCard: () => null }));
vi.mock('@/components/os/hearing/hearings-card', () => ({ HearingsCard: () => null }));
vi.mock('@/components/os/causelist/confirm-view', () => ({ ConfirmCard: () => null }));
vi.mock('@/components/os/identity/identity-prompt', () => ({ IdentityCard: () => null }));
vi.mock('@/components/os/listening/listen-button', () => ({ ListenButton: () => null }));
vi.mock('@/components/os/listening/recordings-view', () => ({ ReadyRecordings: () => null, RecordingsLink: () => null }));

import { CountryProvider } from '@/components/os/country';
import { setCountry, type CountryCode } from '@/lib/os/country';
import TodayPage from '@/app/(os)/today/page';
import MattersPage from '@/app/(os)/matters/page';
import { MatterHeader } from '@/components/os/matter/header';
import { ClosingFlow } from '@/components/os/closing/closing-flow';

afterEach(() => setCountry('US'));

const render = (code: CountryCode, el: React.ReactElement) => renderToStaticMarkup(<CountryProvider code={code}>{el}</CountryProvider>);

/** What a person reads: the text, plus labels, titles and placeholders (not hrefs or ids). */
function readable(html: string): string {
  const attrs = [...html.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]);
  const text = html.replace(/<[^>]+>/g, ' ');
  return [text, ...attrs].join(' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}

const MATTER = {
  id: 'm1', name: 'Ravi Kumar v. State of Telangana', number: 'IK-2026-014', client: 'c1', region: 'IN', classification: 'confidential',
  status: 'active', lisa_state: 'idle', team: ['u1'], walled_users: ['u9'], client_ai_policy: { ai_permitted: 'yes' }, execution_policy: { class_3: 'blocked' },
  court_code: 'TSHC', case_numbers: ['WP/1234/2026'], created: '2026-09-01 10:00:00Z',
};

function setupToday() {
  h.matters = [
    { ...MATTER, id: 'm1', lisa_state: 'blocked' },
    { ...MATTER, id: 'm2', lisa_state: 'running' },
    { ...MATTER, id: 'm3', lisa_state: 'blocked' },
  ];
  h.lists = {};
}

describe('the India site says case', () => {
  it('Today: the count line', () => {
    setupToday();
    const out = readable(render('IN', <TodayPage />));
    expect(out).toContain('2 cases need your attention. Nyaya Setu is working on 1 case.');
    expect(out).not.toMatch(/\bmatters?\b/i);
  });

  it('the case list when there are none yet', () => {
    h.lists = {};
    const out = readable(render('IN', <MattersPage />));
    expect(out).toContain('No cases yet');
    expect(out).toContain('New case');
    expect(out).toMatch(/Search cases/);
    expect(out).not.toMatch(/\bmatters?\b/i);
  });

  it('the case header: the firm number is the file number, the court number stays the case number', () => {
    h.matter = MATTER;
    const out = readable(render('IN', <MatterHeader />));
    expect(out).toContain('File number IK-2026-014');
    expect(out).toContain('Case policy');
    expect(out).not.toMatch(/\bmatters?\b/i);
  });

  it('closing: the follow-ups after a win', () => {
    h.matter = { ...MATTER, outcome: { disposal: 'allowed', result: 'won', decided_on: '2026-10-15' }, followups: [{ kind: 'caveat', status: 'open' }] };
    const out = readable(render('IN', <ClosingFlow />));
    expect(out).toContain('Follow-ups');
    expect(out).toContain('even after the case is closed');
    expect(out).not.toMatch(/\bmatters?\b/i);
  });
});

describe('the US site keeps matter', () => {
  it('Today: the count line', () => {
    setupToday();
    const out = readable(render('US', <TodayPage />));
    expect(out).toContain('2 matters need your attention. Nyaya Setu is working on 1 matter.');
    expect(out).not.toMatch(/\bcases?\b(?! law)/i);
  });

  it('the matter list when there are none yet', () => {
    h.lists = {};
    const out = readable(render('US', <MattersPage />));
    expect(out).toContain('No matters yet');
    expect(out).toContain('New matter');
  });

  it('the matter header', () => {
    h.matter = { ...MATTER, region: 'US' };
    const out = readable(render('US', <MatterHeader />));
    expect(out).toContain('Matter number IK-2026-014');
    expect(out).toContain('Matter policy');
    expect(out).not.toContain('File number');
  });

  it('closing', () => {
    h.matter = { ...MATTER, outcome: { disposal: 'allowed', result: 'won', decided_on: '2026-10-15' }, followups: [{ kind: 'caveat', status: 'open' }] };
    expect(readable(render('US', <ClosingFlow />))).toContain('even after the matter is closed');
  });
});
