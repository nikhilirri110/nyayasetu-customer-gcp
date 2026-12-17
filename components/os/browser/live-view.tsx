'use client';
// The live view of Nyaya Setu's browser: frames from the browser service drawn on a
// canvas, and, while the lawyer holds control, their mouse, wheel and keyboard
// sent back. Take over pauses Nyaya Setu; Hand back lets it carry on.
import * as React from 'react';
import { Hand, MousePointer2, Loader2 } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type BrowserState = { control: 'agent' | 'human'; note: string; task: string; url: string; open: boolean };

export interface LiveViewHandle { take: () => void; giveBack: () => void }

/** matter: that matter's own browser; without it, the lawyer's own. */
export const LiveView = React.forwardRef<LiveViewHandle, { matter?: string; className?: string; onState?: (s: BrowserState) => void }>(function LiveView({ matter, className, onState }, ref) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const ws = React.useRef<WebSocket | null>(null);
  const frameSize = React.useRef({ w: 1280, h: 800 });
  const [state, setState] = React.useState<BrowserState | null>(null);
  const [status, setStatus] = React.useState<'connecting' | 'live' | 'closed' | 'error'>('connecting');
  const [error, setError] = React.useState('');
  const lastMove = React.useRef(0);
  const onStateRef = React.useRef(onState);
  onStateRef.current = onState;
  const human = state?.control === 'human';

  const send = React.useCallback((m: unknown) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)); }, []);

  React.useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = async () => {
      try {
        setStatus('connecting');
        const { url, ticket } = await osApi<{ url: string; ticket: string }>('/browser/ticket', { method: 'POST', json: { matter: matter || '' } });
        const abs = /^wss?:/.test(url) ? url : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${url}`;
        const sock = new WebSocket(`${abs}?t=${encodeURIComponent(ticket)}`);
        ws.current = sock;
        sock.onopen = () => setStatus('live');
        sock.onmessage = (ev) => {
          let m: any;
          try { m = JSON.parse(String(ev.data)); } catch { return; }
          if (m.type === 'frame') {
            const img = new Image();
            img.onload = () => {
              const c = canvas.current;
              if (!c) return;
              frameSize.current = { w: m.w || img.width, h: m.h || img.height };
              if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
              c.getContext('2d')?.drawImage(img, 0, 0);
            };
            img.src = `data:image/jpeg;base64,${m.data}`;
          } else if (m.type === 'state') {
            const s = { control: m.control, note: m.note || '', task: m.task || '', url: m.url || '', open: !!m.open } as BrowserState;
            setState(s);
            onStateRef.current?.(s);
          } else if (m.type === 'error') {
            setError(String(m.message || 'Browser error'));
          }
        };
        sock.onclose = () => {
          ws.current = null;
          if (closed) return;
          setStatus('closed');
          retry = setTimeout(connect, 3000);
        };
      } catch (e: any) {
        if (closed) return;
        setStatus('error');
        setError(e?.message || 'Could not open the browser');
        retry = setTimeout(connect, 5000);
      }
    };
    void connect();
    return () => { closed = true; if (retry) clearTimeout(retry); ws.current?.close(); };
  }, [matter]);

  React.useImperativeHandle(ref, () => ({
    take: () => { send({ type: 'take' }); canvas.current?.focus({ preventScroll: true }); },
    giveBack: () => send({ type: 'return' }),
  }), [send]);

  // Canvas pixels -> page CSS pixels.
  const point = (e: React.MouseEvent | React.WheelEvent) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * frameSize.current.w, y: ((e.clientY - r.top) / r.height) * frameSize.current.h };
  };
  const button = (b: number) => (b === 2 ? 'right' : b === 1 ? 'middle' : 'left');

  return (
    <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-card', className)}>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-[12.5px]">
        <span className={cn('size-2 shrink-0 rounded-full', status === 'live' ? (human ? 'bg-judgment' : 'bg-emerald-500') : 'bg-muted-foreground/40')} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={state?.url}>{state?.url || (status === 'live' ? 'about:blank' : status === 'connecting' ? 'Opening the browser…' : error || 'Reconnecting…')}</span>
        {status === 'live' && (human ? (
          <Button size="sm" variant="secondary" className="h-7" onClick={() => send({ type: 'return' })}><MousePointer2 className="size-3.5" />Hand back to Nyaya Setu</Button>
        ) : (
          <Button size="sm" variant="secondary" className="h-7" onClick={() => { send({ type: 'take' }); canvas.current?.focus({ preventScroll: true }); }}><Hand className="size-3.5" />Take over</Button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1 bg-muted/40">
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={human ? 'Nyaya Setu\'s browser. You are driving.' : 'Nyaya Setu\'s browser, live'}
          className={cn('block h-auto w-full outline-none', human ? 'cursor-default ring-2 ring-judgment/60 ring-inset' : 'cursor-not-allowed')}
          onContextMenu={(e) => human && e.preventDefault()}
          onMouseDown={(e) => { if (!human) return; canvas.current?.focus({ preventScroll: true }); send({ type: 'down', ...point(e), button: button(e.button) }); }}
          onMouseUp={(e) => { if (human) send({ type: 'up', ...point(e), button: button(e.button) }); }}
          onMouseMove={(e) => { if (!human || Date.now() - lastMove.current < 33) return; lastMove.current = Date.now(); send({ type: 'move', ...point(e) }); }}
          onWheel={(e) => { if (human) send({ type: 'wheel', dx: e.deltaX, dy: e.deltaY }); }}
          onKeyDown={(e) => { if (!human) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return; e.preventDefault(); send({ type: 'keydown', key: e.key }); }}
          onKeyUp={(e) => { if (!human) return; e.preventDefault(); send({ type: 'keyup', key: e.key }); }}
          onPaste={(e) => { if (!human) return; e.preventDefault(); send({ type: 'text', text: e.clipboardData.getData('text') }); }}
        />
        {status !== 'live' && (
          <div className="absolute inset-0 grid place-items-center text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin" />{status === 'connecting' ? 'Opening Nyaya Setu\'s browser' : 'Reconnecting'}</span>
          </div>
        )}
      </div>
      {state?.note && <p className="shrink-0 border-t border-line px-3 py-2 text-[12.5px] text-muted-foreground">{state.note}</p>}
    </div>
  );
});
