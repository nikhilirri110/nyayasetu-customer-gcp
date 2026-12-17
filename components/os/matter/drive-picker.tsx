'use client';
// "Google Drive" on a matter's Documents tab: Google's own file picker, opened
// with the lawyer's connection. Nyaya Setu only ever sees the files they pick
// (drive.file); the chosen files are copied into the matter as sources.
import * as React from 'react';
import { HardDrive, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { Btn } from './bits';
import { terms } from '@/lib/os/country';

declare global { interface Window { gapi?: any; google?: any } }

let loader: Promise<void> | null = null;
function loadPicker(): Promise<void> {
  if (window.google?.picker) return Promise.resolve();
  if (!loader) {
    loader = new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://apis.google.com/js/api.js';
      s.async = true;
      s.onload = () => window.gapi.load('picker', { callback: () => resolve(), onerror: () => reject(new Error('Google Picker did not load')) });
      s.onerror = () => { loader = null; reject(new Error('Google Picker did not load')); };
      document.head.appendChild(s);
    });
  }
  return loader;
}

/**
 * Google places the picker at page coordinates taken when it opens; the page
 * then scrolls and the top of the dialog lands off screen. Keep it fixed and
 * centred in the window instead (it is added asynchronously, so watch briefly).
 */
function pinToViewport() {
  let tries = 0;
  const place = () => {
    const d = document.querySelector<HTMLElement>('.picker-dialog');
    if (!d || !d.offsetHeight) { if (++tries < 40) requestAnimationFrame(place); return; }
    const r = d.getBoundingClientRect();
    Object.assign(d.style, {
      position: 'fixed',
      top: `${Math.max(16, (window.innerHeight - r.height) / 2)}px`,
      left: `${Math.max(16, (window.innerWidth - r.width) / 2)}px`,
    });
    const bg = document.querySelector<HTMLElement>('.picker-dialog-bg');
    if (bg) Object.assign(bg.style, { position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh' });
  };
  requestAnimationFrame(place);
}

type Picker = { available: boolean; reason?: string; token?: string; apiKey?: string; appId?: string; email?: string };

export type DriveOutcome =
  | { kind: 'unavailable'; reason: string }
  | { kind: 'cancelled' }
  | { kind: 'added'; created: string[]; skipped: string[] }
  | { kind: 'error'; message: string };

/**
 * Open Google's picker with the lawyer's own connection and copy what they
 * choose into the matter. Resolves when the picker closes: added, cancelled,
 * not available (with the reason to show) or failed. The Documents tab button
 * and the phone app's hosted page (app/m/drive-picker) both run this; the
 * hosted page passes the phone's `token`, which is used for these calls only.
 */
export async function runDrivePicker(matter: string, hooks: { onPicked?: (count: number) => void; token?: string } = {}): Promise<DriveOutcome> {
  try {
    const p = await osApi<Picker>('/drive/picker', { token: hooks.token });
    if (!p.available) return { kind: 'unavailable', reason: p.reason || 'Google Drive is not connected' };
    await loadPicker();
    const g = window.google;
    const docs = new g.picker.DocsView(g.picker.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(g.picker.DocsViewMode.LIST);
    const builder = new g.picker.PickerBuilder();
    // Google's default (about 1050 x 650) is wider than a phone or a narrow window.
    if (window.innerWidth < 1100 || window.innerHeight < 760) builder.setSize(Math.min(1051, window.innerWidth - 48), Math.min(650, window.innerHeight - 140));
    return await new Promise<DriveOutcome>((resolve) => {
      const picker = builder
        .addView(docs)
        .addView(new g.picker.DocsView(g.picker.ViewId.RECENTLY_PICKED))
        .enableFeature(g.picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(p.token).setDeveloperKey(p.apiKey).setAppId(p.appId)
        .setTitle(`Add to this ${terms().matter} from Google Drive${p.email ? ` (${p.email})` : ''}`)
        .setOrigin(window.location.origin)
        .setCallback(async (data: any) => {
          if (data.action === g.picker.Action.CANCEL) { resolve({ kind: 'cancelled' }); return; }
          if (data.action !== g.picker.Action.PICKED) return;
          const files = (data.docs || []).map((d: any) => ({ id: d.id }));
          hooks.onPicked?.(files.length);
          try {
            const r = await osApi<{ created: string[]; skipped: string[] }>(`/matters/${matter}/drive`, { method: 'POST', json: { files }, token: hooks.token });
            resolve({ kind: 'added', created: r.created, skipped: r.skipped });
          } catch (e: any) { resolve({ kind: 'error', message: e?.message || 'Not added' }); }
        })
        .build();
      picker.setVisible(true);
      pinToViewport();
    });
  } catch (e: any) {
    return { kind: 'error', message: e?.message || 'Could not open Google Drive' };
  }
}

export function DrivePickerButton({ matter }: { matter: string }) {
  const [busy, setBusy] = React.useState(false);
  const open = async () => {
    setBusy(true);
    let t: string | number | undefined;
    const r = await runDrivePicker(matter, {
      onPicked: (n) => { t = toast.loading(`Adding ${n} file${n === 1 ? '' : 's'} from Drive`); },
    });
    setBusy(false);
    if (r.kind === 'unavailable') toast.message(r.reason);
    else if (r.kind === 'error') toast.error(r.message, { id: t });
    else if (r.kind === 'added') toast.success(`${r.created.length} added. Nyaya Setu is reading ${r.created.length === 1 ? 'it' : 'them'}.`, { id: t, description: r.skipped.length ? `Not added: ${r.skipped.join('; ')}` : undefined });
  };
  return <Btn disabled={busy} onClick={open}>{busy ? <Loader2 className="animate-spin" /> : <HardDrive />} Google Drive</Btn>;
}
