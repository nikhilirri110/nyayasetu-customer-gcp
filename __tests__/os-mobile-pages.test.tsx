// @vitest-environment jsdom
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A stand-in PocketBase auth store that records what happens to the token.
const h = vi.hoisted(() => {
  const store = {
    token: '' as string,
    record: null as any,
    log: [] as string[],
    save(t: string, r: any) { this.token = t; this.record = r; this.log.push(`save:${t}`); },
    clear() { this.token = ''; this.record = null; this.log.push('clear'); },
  };
  return {
    store,
    runDrivePicker: vi.fn(),
    replace: vi.fn(),
    getOne: vi.fn(),
  };
});

vi.mock('@/lib/os/pb', () => ({
  pb: () => ({ authStore: h.store, collection: () => ({ getOne: h.getOne }) }),
}));
vi.mock('@/components/os/matter/drive-picker', () => ({ runDrivePicker: h.runDrivePicker }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: h.replace }) }));

import DrivePickerPage from '@/app/m/drive-picker/page';
import { BrowserTaskRedirect } from '@/components/os/mobile/browser-task-redirect';
import { handoff } from '@/lib/os/drive-handoff';

let root: Root;
let box: HTMLElement;
const mount = async (el: React.ReactElement) => { await act(async () => { root.render(el); }); };
const text = () => box.textContent || '';
const click = async (label: RegExp) => {
  const b = [...box.querySelectorAll('button')].find((x) => label.test(x.textContent || ''));
  if (!b) throw new Error(`no button ${label}`);
  await act(async () => { b.click(); });
};

const storage = () => JSON.stringify(Object.entries({ ...window.localStorage }));

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('pocketbase_auth', JSON.stringify({ token: 'web-session', record: { id: 'u9' } }));
  h.store.token = ''; h.store.record = null; h.store.log = [];
  h.runDrivePicker.mockReset(); h.replace.mockReset(); h.getOne.mockReset();
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  box.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('hosted Drive picker page', () => {
  const open = (hash: string) => window.history.replaceState(null, '', `/m/drive-picker${hash}`);
  // The phone's token lives only in this page's memory: the site's shared, persisted
  // PocketBase session (and so localStorage) is never read or written, whatever the link says.
  const untouched = (before: string) => {
    expect(h.store.log).toEqual([]);
    expect(h.store.token).toBe('web-session');
    expect(storage()).toBe(before);
  };
  beforeEach(() => { h.store.token = 'web-session'; h.store.record = { id: 'u9' }; });

  it('strips_the_fragment_and_keeps_the_token_off_the_shared_session', async () => {
    const before = storage();
    open('#t=secret-token&matter=abc123');
    await mount(React.createElement(DrivePickerPage));
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain('secret-token');
    expect(box.querySelector('button')?.disabled).toBe(false);
    expect(storage()).not.toContain('secret-token');
    untouched(before);
  });

  it('success_returns_to_the_app_with_the_count_using_the_link_token', async () => {
    const before = storage();
    open('#t=secret-token&matter=abc123');
    const go = vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'added', created: ['a', 'b', 'c'], skipped: [] });
    await mount(React.createElement(DrivePickerPage));
    await click(/Choose files/);
    expect(h.runDrivePicker).toHaveBeenCalledWith('abc123', { token: 'secret-token' });
    expect(go).toHaveBeenCalledWith('councilgptos://drive-done?count=3');
    untouched(before);
  });

  it('failure_returns_to_the_app_with_the_message', async () => {
    const before = storage();
    open('#t=secret-token&matter=abc123');
    const go = vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'error', message: 'Not on this matter team & more' });
    await mount(React.createElement(DrivePickerPage));
    await click(/Choose files/);
    expect(go).toHaveBeenCalledWith(`councilgptos://drive-done?error=${encodeURIComponent('Not on this matter team & more')}`);
    untouched(before);
  });

  it('cancelling_the_picker_stays_on_the_page', async () => {
    open('#t=secret-token&matter=abc123');
    const go = vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'cancelled' });
    await mount(React.createElement(DrivePickerPage));
    await click(/Choose files/);
    expect(go).not.toHaveBeenCalled();
    expect(box.querySelector('button')?.disabled).toBe(false);
  });

  it('not_set_up_shows_the_reason', async () => {
    const before = storage();
    open('#t=secret-token&matter=abc123');
    vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'unavailable', reason: 'Google Drive is not set up on this site.' });
    await mount(React.createElement(DrivePickerPage));
    await click(/Choose files/);
    expect(text()).toContain('Google Drive is not set up on this site.');
    untouched(before);
  });

  it('link_without_a_token_shows_the_incomplete_message', async () => {
    const before = storage();
    open('');
    const go = vi.spyOn(handoff, 'to').mockImplementation(() => {});
    await mount(React.createElement(DrivePickerPage));
    expect(text()).toContain('This link is incomplete');
    expect(go).not.toHaveBeenCalled();
    untouched(before);
  });

  it('link_with_a_bad_matter_id_shows_the_incomplete_message', async () => {
    open('#t=tok&matter=Bad%20Id');
    await mount(React.createElement(DrivePickerPage));
    expect(text()).toContain('This link is incomplete');
  });

  it('a_crafted_link_never_replaces_the_web_session', async () => {
    const before = storage();
    open('#t=attacker-token&matter=abc123');
    vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'added', created: ['a'], skipped: [] });
    await mount(React.createElement(DrivePickerPage));
    await click(/Choose files/);
    await act(async () => { root.unmount(); });
    root = createRoot(box);
    expect(storage()).not.toContain('attacker-token');
    untouched(before);
  });

  it('shows_close_this_page_when_the_app_does_not_take_over', async () => {
    open('#t=secret-token&matter=abc123');
    vi.spyOn(handoff, 'to').mockImplementation(() => {});
    h.runDrivePicker.mockResolvedValue({ kind: 'added', created: ['a'], skipped: [] });
    await mount(React.createElement(DrivePickerPage));
    vi.useFakeTimers();
    await click(/Choose files/);
    expect(text()).not.toContain('You can close this page');
    await act(async () => { vi.advanceTimersByTime(2100); });
    expect(text()).toContain('You can close this page and return to the Nyaya Setu app.');
  });
});

describe('osApi with an explicit token', () => {
  it('sends that token and leaves the shared session alone', async () => {
    const real = await vi.importActual<typeof import('@/lib/os/pb')>('@/lib/os/pb');
    const before = storage();
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => { seen.push(new Headers(init.headers).get('Authorization') || ''); return new Response('{"ok":true}', { status: 200 }); }));
    try { await real.osApi('/drive/picker', { token: 'phone-token' }); } finally { vi.unstubAllGlobals(); }
    expect(seen).toEqual(['Bearer phone-token']);
    expect(storage()).toBe(before);
  });
});

describe('/m/browser/:id redirect', () => {
  it('goes_to_the_matter_browser_task', async () => {
    h.getOne.mockResolvedValue({ matter: 'm1' });
    await mount(React.createElement(BrowserTaskRedirect, { id: 'bt1' }));
    expect(h.getOne).toHaveBeenCalledWith('bt1');
    expect(h.replace).toHaveBeenCalledWith('/matters/m1?tab=browser&task=bt1');
  });

  it('falls_back_to_the_browser_page_when_the_task_cannot_be_read', async () => {
    h.getOne.mockRejectedValue(new Error('404'));
    await mount(React.createElement(BrowserTaskRedirect, { id: 'bt1' }));
    expect(h.replace).toHaveBeenCalledWith('/browser');
  });
});
