'use client';
// Add-in session: the paired token (localStorage, per origin — Office keeps it
// across launches), the lawyer, their matters, and the selected matter.
import * as React from 'react';

const TOKEN_KEY = 'cgpt.addin.token';
const MATTER_KEY = 'cgpt.addin.matter';

export interface AddinMatter { id: string; name: string; number: string; client: string; region: string; playbook: string; parties: string[]; lisa_state: string }
export interface AddinSession {
  user: { id: string; name: string; email: string; role: string; initials: string; title?: string };
  token: { id: string; name: string; expires: string } | null;
  matters: AddinMatter[];
  playbooks: { id: string; name: string; practice: string }[];
  clauses: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) { super(message); }
}

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };

export function getToken() { return read(TOKEN_KEY); }

export async function addinFetch<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = getToken();
  if (t) headers.set('Authorization', `Bearer ${t}`);
  let body = init.body;
  if (init.json !== undefined) { headers.set('Content-Type', 'application/json'); body = JSON.stringify(init.json); }
  let res: Response;
  try {
    res = await fetch(path.startsWith('/api/') ? path : `/api/os/addin${path}`, { ...init, headers, body });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'Nyaya Setu is unreachable. Check your connection and try again.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data);
  return data as T;
}

interface Ctx {
  status: 'loading' | 'signed-out' | 'ready';
  session: AddinSession | null;
  matterId: string;
  matter: AddinMatter | null;
  setMatter: (id: string) => void;
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Call on any 401 from an API call. */
  expired: () => void;
  refresh: () => Promise<void>;
}

const SessionCtx = React.createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<Ctx['status']>('loading');
  const [session, setSession] = React.useState<AddinSession | null>(null);
  const [matterId, setMatterId] = React.useState('');

  const load = React.useCallback(async () => {
    if (!getToken()) { setStatus('signed-out'); return; }
    try {
      const s = await addinFetch<AddinSession>('/session');
      setSession(s);
      const saved = read(MATTER_KEY) || '';
      setMatterId(s.matters.some((m) => m.id === saved) ? saved : '');
      setStatus('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { write(TOKEN_KEY, null); setStatus('signed-out'); return; }
      // Network trouble: keep the token, surface as signed-out only if we have nothing.
      setStatus(session ? 'ready' : 'signed-out');
    }
  }, [session]);

  React.useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const value: Ctx = {
    status, session, matterId,
    matter: session?.matters.find((m) => m.id === matterId) || null,
    setMatter: (id) => { setMatterId(id); write(MATTER_KEY, id || null); },
    async signIn(token) { write(TOKEN_KEY, token); setStatus('loading'); await load(); },
    async signOut() {
      try { await addinFetch('/session', { method: 'DELETE' }); } catch { /* revoke best-effort */ }
      write(TOKEN_KEY, null); setSession(null); setStatus('signed-out');
    },
    expired() { write(TOKEN_KEY, null); setSession(null); setStatus('signed-out'); },
    refresh: load,
  };
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = React.useContext(SessionCtx);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}

/** Run one Nyaya Setu call with loading/error/abort state. */
export function useLisaCall<T>() {
  const { expired } = useSession();
  const [state, setState] = React.useState<{ busy: boolean; error: ApiError | null; data: T | null; startedAt: number }>({ busy: false, error: null, data: null, startedAt: 0 });
  const ctrl = React.useRef<AbortController | null>(null);
  const run = React.useCallback(async (fn: (signal: AbortSignal) => Promise<T>) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setState({ busy: true, error: null, data: null, startedAt: Date.now() });
    try {
      const data = await fn(c.signal);
      if (!c.signal.aborted) setState({ busy: false, error: null, data, startedAt: 0 });
      return data;
    } catch (e: any) {
      if (c.signal.aborted || e?.name === 'AbortError') { setState((s) => ({ ...s, busy: false })); return null; }
      const err = e instanceof ApiError ? e : new ApiError(500, e?.message || 'Something went wrong');
      if (err.status === 401) expired();
      setState({ busy: false, error: err, data: null, startedAt: 0 });
      return null;
    }
  }, [expired]);
  const stop = React.useCallback(() => ctrl.current?.abort(), []);
  const reset = React.useCallback(() => setState({ busy: false, error: null, data: null, startedAt: 0 }), []);
  return { ...state, run, stop, reset, setData: (data: T | null) => setState((s) => ({ ...s, data })) };
}

export function webUrl(path: string) {
  return `${window.location.origin}${path}`;
}
