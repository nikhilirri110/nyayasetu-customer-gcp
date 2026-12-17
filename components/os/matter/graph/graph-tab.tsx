'use client';
// Graph tab: the matter as a network. Documents, and the people, events, laws
// and facts they name, joined by verified links. Nyaya Setu's reading of the whole
// (contradictions, bridges, gaps) sits beside it; every quote opens its source.
import * as React from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  ArrowRight, CalendarRange, CircleDashed, Clock, CornerDownRight, Eye, FileText, Loader2, Maximize2, Minimize2, Minus,
  Network, Plus, Quote, RefreshCw, Repeat, Route, Scan, Search, ShieldCheck, TriangleAlert, Waypoints, X,
} from 'lucide-react';
import { pb, osApi } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import { dedash, relTime } from '@/lib/os/format';
import { removedGraphDocs } from '@/lib/os/source-delete';
import { cn } from '@/lib/utils';
import { LisaGlyph } from '@/components/brand';
import { useMatter } from '../data';
import { useCockpitNav } from '../nav';
import { DocumentReader } from '../documents-tab';
import { GraphCanvas, type CanvasHandle } from './canvas';
import {
  COMMUNITY_TINT, TYPE_COLOR, TYPE_LABEL, TYPE_SINGULAR, nodeColor,
  type GraphEdge, type GraphNode, type GraphRecord, type Insight, type Lens, type MatterGraph, type NodeType,
} from './types';
import { terms } from '@/lib/os/country';

const INSIGHT_META: Record<Insight['kind'], { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }> = {
  contradiction: { label: 'Contradiction', icon: TriangleAlert, tone: 'text-blocked' },
  bridge: { label: 'Bridge', icon: Waypoints, tone: 'text-[var(--graph-accent)]' },
  gap: { label: 'Gap in the record', icon: CircleDashed, tone: 'text-run' },
  pattern: { label: 'Pattern', icon: Repeat, tone: 'text-ok' },
  timeline: { label: 'Timeline', icon: Clock, tone: 'text-judgment' },
  perspective: { label: 'Other side’s view', icon: Eye, tone: 'text-[var(--graph-law)]' },
};
const WEIGHT_ORDER = { high: 0, medium: 1, low: 2 } as const;

export function GraphTab() {
  const { id, sources } = useMatter();
  const f = React.useMemo(() => pb().filter('matter = {:m}', { m: id }), [id]);
  const { items, loading } = useLiveList<GraphRecord>('matter_graphs', { filter: f, sort: '-updated' });
  const rec = items[0];
  const [requesting, setRequesting] = React.useState(false);
  const build = async () => {
    setRequesting(true);
    try { await osApi(`/matters/${id}/graph`, { method: 'POST', json: {} }); } catch (e: any) { toast.error(e.message); } finally { setRequesting(false); }
  };
  const readable = sources.filter((s) => ['indexed', 'reviewed', 'reviewing'].includes(s.status) && !sources.some((o) => o.supersedes === s.id));
  // Keyed by build time: a re-delivered record must not re-run the layout.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const graph = React.useMemo(() => (rec?.graph?.nodes?.length ? rec.graph : null), [rec?.graph?.built_at, rec?.id]);
  const working = rec && ['queued', 'building'].includes(rec.status);

  return (
    <>
      {loading ? (
        <Stage><div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div></Stage>
      ) : graph ? (
        <GraphView graph={graph} rec={rec!} working={!!working || requesting} onRebuild={build} newDocs={readable.filter((s) => rec!.built_at && s.created > rec!.built_at).length} removedDocs={removedGraphDocs(graph.nodes, new Set(sources.map((s) => s.id)))} />
      ) : (
        <Stage>
          <Constellation />
          <div className="relative grid h-full place-items-center px-6">
            <div className="max-w-lg text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-border bg-foreground/[0.04]"><Network className="size-5 text-[var(--graph-accent)]" /></span>
              <h2 className="mt-5 font-serif text-[26px] leading-tight text-foreground">See how this {terms().matter} fits together</h2>
              <p className="mt-3 text-[14px] leading-relaxed text-pretty text-foreground/65">
                Nyaya Setu maps the people, organizations, events, laws and facts across {readable.length > 1 ? `all ${readable.length} documents` : readable.length === 1 ? 'the one document' : 'every document'}. Every link carries a verified quote, and it flags contradictions, bridges and gaps.
              </p>
              {working ? (
                <BuildProgress rec={rec!} />
              ) : rec?.status === 'failed' ? (
                <div className="mt-6 space-y-3">
                  <p className="rounded-lg border border-blocked/30 bg-blocked-soft px-3 py-2 text-[13px] text-blocked">The last build did not finish{rec.error ? `: ${rec.error.slice(0, 160)}` : ''}.</p>
                  <StageBtn primary onClick={build} disabled={requesting}><RefreshCw className="size-4" /> Try again</StageBtn>
                </div>
              ) : (
                <div className="mt-7 flex flex-col items-center gap-3">
                  <StageBtn primary onClick={build} disabled={requesting || !readable.length}>{requesting ? <Loader2 className="size-4 animate-spin" /> : <LisaGlyph className="size-4" />} Build the knowledge graph</StageBtn>
                  <p className="text-[12px] text-muted-foreground">{readable.length ? `About a minute for a typical ${terms().matter}. Stays inside the firm.` : `Add documents to the ${terms().matter} first.`}</p>
                </div>
              )}
            </div>
          </div>
        </Stage>
      )}
      <DocumentReader />
    </>
  );
}

/**
 * The night stage. In the page it fills exactly the visible space below its own
 * top edge (no page scroll needed to see the whole graph). Full screen uses the
 * browser's Fullscreen API, falling back to a fixed overlay portalled to <body>
 * (a transformed ancestor would otherwise trap position: fixed).
 */
const Stage = React.forwardRef<HTMLDivElement, { children: React.ReactNode; className?: string; overlay?: boolean; native?: boolean }>(function Stage({ children, className, overlay, native }, ref) {
  const inner = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => inner.current!);
  const [height, setHeight] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    if (overlay || native) return;
    const measure = () => {
      const el = inner.current;
      if (!el) return;
      const docTop = el.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(520, Math.round(window.innerHeight - docTop - 28)));
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    if (inner.current?.parentElement) ro.observe(inner.current.parentElement);
    return () => { window.removeEventListener('resize', measure); ro.disconnect(); };
  }, [overlay, native]);
  const node = (
    <div ref={inner} className={cn('relative overflow-hidden border border-border bg-background text-foreground shadow-sm',
      overlay ? 'fixed inset-0 z-[100] rounded-none border-0' : native ? 'rounded-none border-0' : 'rounded-2xl', className)}
      style={{ ...(overlay || native ? { height: '100%', width: '100%' } : { height: height ?? 'calc(100dvh - 12rem)' }),
        backgroundImage: 'radial-gradient(color-mix(in oklab, var(--foreground) 7%, transparent) 1px, transparent 1px)', backgroundSize: '22px 22px' }}>
      {children}
    </div>
  );
  return overlay ? createPortal(node, document.body) : node;
});

function StageBtn({ primary, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button type="button" {...rest} className={cn('inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-medium transition-colors disabled:opacity-40',
      primary ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border bg-card text-foreground/85 hover:bg-muted hover:text-foreground', className)}>
      {children}
    </button>
  );
}

function IconBtn({ label, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={cn('grid size-8 place-items-center rounded-md text-foreground/70 transition-colors hover:bg-foreground/[0.08] hover:text-foreground disabled:opacity-40', className)}>
      {children}
    </button>
  );
}

function BuildProgress({ rec }: { rec: GraphRecord }) {
  return (
    <div className="mx-auto mt-7 w-full max-w-sm" aria-live="polite">
      <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
        <div className="h-full rounded-full bg-[var(--graph-accent)] transition-[width] duration-700 ease-out" style={{ width: `${Math.max(4, rec.progress || 0)}%` }} />
      </div>
      <p className="mt-3 flex items-center justify-center gap-2 text-[13px] text-foreground/70"><Loader2 className="size-3.5 animate-spin text-[var(--graph-accent)]" />{rec.status === 'queued' ? 'Waiting for Nyaya Setu…' : rec.note || 'Building…'}</p>
    </div>
  );
}

/** Slow drifting points behind the empty state. */
function Constellation() {
  const pts = React.useMemo(() => Array.from({ length: 34 }, (_, i) => ({ x: (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1, y: (Math.sin(i * 78.233) * 12345.678 % 1 + 1) % 1, r: 1 + (i % 3) })), []);
  const lines = React.useMemo(() => {
    const out: [number, number][] = [];
    pts.forEach((p, i) => pts.forEach((q, j) => { if (j > i && Math.hypot(p.x - q.x, (p.y - q.y) * 0.6) < 0.16) out.push([i, j]); }));
    return out;
  }, [pts]);
  return (
    <svg className="pointer-events-none absolute inset-0 size-full opacity-60 [animation:graph-drift_24s_ease-in-out_infinite_alternate]" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {lines.map(([i, j]) => <line key={`${i}-${j}`} x1={pts[i].x * 100} y1={pts[i].y * 100} x2={pts[j].x * 100} y2={pts[j].y * 100} stroke="currentColor" strokeOpacity={0.08} strokeWidth="0.12" />)}
      {pts.map((p, i) => <circle key={i} cx={p.x * 100} cy={p.y * 100} r={p.r * 0.18} style={{ fill: Object.values(TYPE_COLOR)[i % 9] }} opacity={0.35} />)}
    </svg>
  );
}

// ── the graph ─────────────────────────────────────────────────────────────
function GraphView({ graph, rec, working, onRebuild, newDocs, removedDocs }: { graph: MatterGraph; rec: GraphRecord; working: boolean; onRebuild: () => void; newDocs: number; removedDocs: number }) {
  const nav = useCockpitNav();
  const canvasRef = React.useRef<CanvasHandle>(null);
  const tipRef = React.useRef<HTMLDivElement>(null);
  const [lens, setLens] = React.useState<Lens>('network');
  const [hidden, setHidden] = React.useState<Set<string>>(new Set());
  const [selected, setSelected] = React.useState<string | null>(null);
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [insight, setInsight] = React.useState<string | null>(null);
  const [path, setPath] = React.useState<string[] | null>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const [native, setNative] = React.useState(false);     // browser full screen
  const [overlay, setOverlay] = React.useState(false);   // fallback: fixed overlay
  const fullscreen = native || overlay;
  React.useEffect(() => {
    const on = () => setNative(!!document.fullscreenElement && document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFullscreen = () => {
    if (native) { void document.exitFullscreen?.(); return; }
    if (overlay) { setOverlay(false); return; }
    const el = stageRef.current;
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => setOverlay(true));
    else setOverlay(true);
  };
  // The document reader opens as a sheet on <body>: leave full screen so it is visible.
  const openDoc = (sid: string) => { if (document.fullscreenElement) void document.exitFullscreen?.(); setOverlay(false); nav.openDoc(sid); };
  const focusParam = nav.params.get('focus');
  const [focusNodes, setFocusNodes] = React.useState<string[] | null>(null);

  const byId = React.useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const docTitle = React.useCallback((sid: string) => byId.get(`d:${sid}`)?.label || 'Document', [byId]);
  const adjacency = React.useMemo(() => {
    const m = new Map<string, { e: GraphEdge; other: string }[]>();
    for (const n of graph.nodes) m.set(n.id, []);
    for (const e of graph.edges) {
      if (e.kind === 'shares') continue;
      m.get(e.source)?.push({ e, other: e.target });
      m.get(e.target)?.push({ e, other: e.source });
    }
    return m;
  }, [graph]);
  const communityLabels = React.useMemo(() => new Map(graph.communities.map((c) => [c.id, c.label])), [graph]);

  // Nyaya Setu's trail arrives as ?focus=a,b,c
  React.useEffect(() => {
    if (!focusParam) return;
    const ids = focusParam.split(',').filter((i) => byId.has(i));
    if (ids.length) { setFocusNodes(ids); setLens('network'); setSelected(null); setInsight(null); setPath(null); setTimeout(() => canvasRef.current?.fit(ids, 120), 900); }
    nav.go({ focus: null }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusParam]);

  const highlight = React.useMemo(() => {
    const ids = path || (insight ? graph.insights.find((i) => i.id === insight)?.nodes : null) || focusNodes;
    if (!ids?.length) return null;
    const set = new Set(ids);
    const edges = new Set<string>();
    if (path) for (let i = 0; i < path.length - 1; i++) {
      const e = adjacency.get(path[i])?.find((x) => x.other === path[i + 1]);
      if (e) edges.add(e.e.id);
    } else for (const e of graph.edges) if (e.kind !== 'shares' && e.kind !== 'mentions' && set.has(e.source) && set.has(e.target)) edges.add(e.id);
    return { nodes: set, edges };
  }, [path, insight, focusNodes, graph, adjacency]);

  const clearFocus = () => { setInsight(null); setPath(null); setFocusNodes(null); };

  const findPath = React.useCallback((from: string, to: string) => {
    const bfs = (avoidDocs: boolean) => {
      const prev = new Map<string, string>([[from, '']]);
      const q = [from];
      for (let i = 0; i < q.length; i++) {
        const v = q[i];
        if (v === to) break;
        for (const { other } of adjacency.get(v) || []) {
          if (prev.has(other)) continue;
          if (avoidDocs && other !== to && byId.get(other)?.type === 'document') continue;
          prev.set(other, v); q.push(other);
        }
      }
      if (!prev.has(to)) return null;
      const p = [to];
      while (p[0] !== from) p.unshift(prev.get(p[0])!);
      return p;
    };
    return bfs(true) || bfs(false);
  }, [adjacency, byId]);

  const onSelect = React.useCallback((nid: string | null, ev: { shift: boolean; double: boolean }) => {
    if (!nid) { setSelected(null); clearFocus(); return; }
    const n = byId.get(nid);
    if (ev.double && n?.type === 'document' && n.ref) { openDoc(n.ref); return; }
    if (ev.shift && selected && selected !== nid) {
      const p = findPath(selected, nid);
      if (p) { setInsight(null); setFocusNodes(null); setPath(p); canvasRef.current?.fit(p, 110); }
      else toast.message(`${byId.get(selected)?.label} and ${n?.label} are not connected in the record.`);
      return;
    }
    setPath(null); setInsight(null); setFocusNodes(null);
    setSelected(nid);
  }, [byId, selected, findPath, openDoc]);

  const onHover = React.useCallback((nid: string | null) => setHovered(nid), []);
  const onFrame = React.useCallback(() => {
    const el = tipRef.current;
    if (!el) return;
    const id = el.dataset.id;
    const p = id ? canvasRef.current?.screenOf(id) : null;
    if (p) { el.style.transform = `translate(${Math.round(p.x + 16)}px, ${Math.round(p.y - 12)}px)`; el.style.opacity = '1'; }
  }, []);

  const activate = (i: Insight) => {
    if (insight === i.id) { setInsight(null); return; }
    setPath(null); setFocusNodes(null); setSelected(null); setLens('network');
    setInsight(i.id);
    setTimeout(() => canvasRef.current?.fit(i.nodes, 120), 60);
  };

  const leaveFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen?.(); setOverlay(false); };
  const ask = (q: string) => { leaveFullscreen(); nav.setTab('lisa', { ask: q }); };
  const types = (Object.keys(TYPE_LABEL) as NodeType[]).filter((t) => (graph.stats.by_type[t] || 0) > 0);
  const hov = hovered ? byId.get(hovered) : null;
  const sel = selected ? byId.get(selected) : null;
  const dated = graph.nodes.filter((n) => n.date && ['document', 'event', 'claim', 'issue', 'law', 'asset'].includes(n.type)).length >= 2;

  React.useEffect(() => {
    if (!overlay) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOverlay(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [overlay]);

  return (
    <Stage ref={stageRef} native={native} overlay={overlay}>
      <GraphCanvas ref={canvasRef} nodes={graph.nodes} edges={graph.edges} communityLabels={communityLabels} lens={lens} hidden={hidden}
        selected={selected} highlight={highlight} onSelect={onSelect} onHover={onHover} onFrame={onFrame} />

      {/* hover card */}
      {hov && hov.id !== selected && (
        <div ref={tipRef} data-id={hov.id} className="glass-strong pointer-events-none absolute top-0 left-0 z-10 max-w-[280px] rounded-xl px-3 py-2 opacity-0 transition-opacity">
          <p className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase"><TypeGlyph n={hov} />{TYPE_SINGULAR[hov.type]}{hov.date && ` · ${fmtDate(hov.date)}`}</p>
          <p className="mt-0.5 text-[13px] leading-snug font-medium text-foreground">{hov.label}</p>
          {hov.summary && <p className="mt-1 line-clamp-3 text-[12px] leading-snug text-foreground/60">{dedash(hov.summary)}</p>}
          <p className="mt-1.5 text-[11px] text-muted-foreground">{hov.type === 'document' ? 'Click to inspect · double-click to open' : `In ${hov.sources.length} document${hov.sources.length === 1 ? '' : 's'} · ${adjacency.get(hov.id)?.length || 0} links`}{selected && selected !== hov.id ? ' · shift-click to trace a path' : ''}</p>
        </div>
      )}

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start gap-2 p-3">
        <div className="glass pointer-events-auto flex items-center rounded-lg border border-foreground/[0.08] p-0.5" role="tablist" aria-label="Graph view">
          {([['network', Network, 'Network'], ['documents', FileText, 'Documents'], ['timeline', CalendarRange, 'Timeline']] as const).map(([k, Icon, label]) => (
            <button key={k} role="tab" aria-selected={lens === k} disabled={k === 'timeline' && !dated} onClick={() => { setLens(k); setSelected(null); clearFocus(); }}
              className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] transition-colors disabled:opacity-30',
                lens === k ? 'bg-foreground/[0.1] font-medium text-foreground' : 'text-foreground/60 hover:text-foreground')}>
              <Icon className="size-3.5" />{label}
            </button>
          ))}
        </div>
        <NodeSearch nodes={graph.nodes} onPick={(n) => { setLens(n.date || lens !== 'timeline' ? lens : 'network'); clearFocus(); setSelected(n.id); setTimeout(() => canvasRef.current?.fit([n.id, ...(adjacency.get(n.id) || []).map((x) => x.other)], 140), 50); }} />
        <div className="ml-auto flex items-center gap-2">
          {(working || newDocs > 0 || removedDocs > 0) && (
            <div className="glass pointer-events-auto flex h-9 items-center gap-2 rounded-lg border border-foreground/[0.08] px-3 text-[12.5px] text-foreground/75">
              {working ? <><Loader2 className="size-3.5 animate-spin text-[var(--graph-accent)]" />{rec.status === 'building' ? (rec.note || 'Refreshing') : 'Queued'}{rec.status === 'building' && rec.progress ? ` · ${rec.progress}%` : ''}</>
                : <>{[newDocs > 0 && `${newDocs} new document${newDocs > 1 ? 's' : ''}`, removedDocs > 0 && `${removedDocs} document${removedDocs > 1 ? 's' : ''} deleted`].filter(Boolean).join(', ')} since this graph was built <button onClick={onRebuild} className="font-medium text-[var(--graph-accent)] hover:underline">Refresh</button></>}
            </div>
          )}
          <div className="glass pointer-events-auto flex items-center rounded-lg border border-foreground/[0.08] p-0.5">
            <IconBtn label="Zoom out" onClick={() => canvasRef.current?.zoom(1 / 1.35)}><Minus className="size-4" /></IconBtn>
            <IconBtn label="Zoom in" onClick={() => canvasRef.current?.zoom(1.35)}><Plus className="size-4" /></IconBtn>
            <IconBtn label="Fit to screen" onClick={() => canvasRef.current?.fit(highlight ? [...highlight.nodes] : undefined)}><Scan className="size-4" /></IconBtn>
            <IconBtn label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullscreen}>{fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</IconBtn>
            <IconBtn label="Rebuild the graph from the current record" onClick={onRebuild} disabled={working}><RefreshCw className={cn('size-4', working && 'animate-spin')} /></IconBtn>
          </div>
        </div>
      </div>

      {/* legend + filters */}
      <div className="pointer-events-none absolute bottom-0 left-0 z-10 flex max-w-[calc(100%-400px)] flex-col gap-2 p-3 max-lg:max-w-full">
        {lens === 'network' && !highlight && (
          <p className="pointer-events-auto max-w-md text-[11.5px] leading-snug text-muted-foreground max-sm:hidden">Click to inspect · Shift-click a second node to trace the link · Scroll to zoom</p>
        )}
        <div className="glass pointer-events-auto flex flex-wrap gap-1 rounded-lg border border-foreground/[0.08] p-1">
          {types.map((t) => {
            const off = hidden.has(t);
            return (
              <button key={t} onClick={() => setHidden((h) => { const n = new Set(h); if (off) n.delete(t); else n.add(t); return n; })} aria-pressed={!off}
                className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors hover:bg-foreground/[0.06]', off ? 'text-muted-foreground line-through' : 'text-foreground/80')}>
                <TypeGlyph n={{ type: t, tag: 'high' }} dim={off} />{TYPE_LABEL[t]} <span className="font-mono text-[10.5px] text-muted-foreground">{graph.stats.by_type[t]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* right panel */}
      <aside className="elev-2 absolute top-14 right-3 bottom-3 z-10 flex w-[360px] flex-col overflow-hidden rounded-xl border border-border bg-card max-lg:top-auto max-lg:left-3 max-lg:h-[46%] max-lg:w-auto">
        {path ? (
          <PathPanel path={path} byId={byId} adjacency={adjacency} docTitle={docTitle} onOpenDoc={(s) => openDoc(s)} onClose={() => setPath(null)}
            onAsk={() => ask(`How is ${byId.get(path[0])?.label} connected to ${byId.get(path[path.length - 1])?.label}, and what does that chain mean for our position?`)} />
        ) : sel ? (
          <Inspector node={sel} byId={byId} adjacency={adjacency} graph={graph} docTitle={docTitle} onClose={() => setSelected(null)} onOpenDoc={(s) => openDoc(s)}
            onPick={(nid) => { setSelected(nid); canvasRef.current?.fit([nid, ...(adjacency.get(nid) || []).map((x) => x.other)], 140); }}
            onAsk={() => ask(sel.type === 'document' ? `What does "${sel.label}" add to this ${terms().matter}, and how does it connect to the other documents?` : `Tell me about ${sel.label}: how it connects to the rest of this ${terms().matter} and what it means for our position.`)} />
        ) : (
          <InsightsPanel graph={graph} rec={rec} active={insight} focusNodes={focusNodes} onActivate={activate} onClearFocus={() => setFocusNodes(null)} byId={byId}
            onAsk={(i) => ask(`Walk me through this finding from the knowledge graph: "${i.title}". What should we do about it?`)} />
        )}
      </aside>

      {/* text alternative */}
      <div className="sr-only">
        <h3>Knowledge graph: {graph.headline}</h3>
        <ul>{graph.insights.map((i) => <li key={i.id}>{INSIGHT_META[i.kind].label}: {i.title}. {i.detail}</li>)}</ul>
      </div>
    </Stage>
  );
}

function TypeGlyph({ n, dim }: { n: { type: NodeType; tag?: string }; dim?: boolean }) {
  const c = nodeColor(n);
  const style = { opacity: dim ? 0.35 : 1 };
  if (n.type === 'document') return <span className="inline-block h-[11px] w-[9px] rounded-[1.5px] border-[1.5px]" style={{ ...style, borderColor: c }} aria-hidden />;
  if (n.type === 'issue') return <span className="inline-block size-[8px] rotate-45 rounded-[1px]" style={{ ...style, background: c }} aria-hidden />;
  if (n.type === 'law') return <svg viewBox="0 0 10 10" className="size-[10px]" style={style} aria-hidden><polygon points="5,0.5 9,2.75 9,7.25 5,9.5 1,7.25 1,2.75" style={{ fill: c }} /></svg>;
  return <span className="inline-block size-[9px] rounded-full" style={{ ...style, background: c }} aria-hidden />;
}

function fmtDate(d: string) {
  const t = Date.parse(d);
  return Number.isNaN(t) ? d : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function NodeSearch({ nodes, onPick }: { nodes: GraphNode[]; onPick: (n: GraphNode) => void }) {
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [cur, setCur] = React.useState(0);
  const hits = React.useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return nodes.map((n) => {
      const hay = [n.label, ...n.aliases].join(' ').toLowerCase();
      const s = n.label.toLowerCase().startsWith(t) ? 3 : hay.includes(t) ? 2 : n.summary.toLowerCase().includes(t) ? 1 : 0;
      return { n, s: s + n.centrality };
    }).filter((x) => x.s >= 1).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.n);
  }, [q, nodes]);
  const pick = (n: GraphNode) => { onPick(n); setQ(''); setOpen(false); };
  return (
    <div className="pointer-events-auto relative w-64 max-sm:w-full">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setCur(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setCur((c) => Math.min(hits.length - 1, c + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setCur((c) => Math.max(0, c - 1)); }
          else if (e.key === 'Enter' && hits[cur]) pick(hits[cur]);
          else if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); }
        }}
        placeholder="Find a person, law, date…" aria-label="Find in graph"
        className="glass h-9 w-full rounded-lg border border-foreground/[0.08] pr-3 pl-8 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-[var(--graph-accent)]/50" />
      {open && hits.length > 0 && (
        <ul className="glass-strong absolute top-10 left-0 z-20 w-80 overflow-hidden rounded-xl py-1" role="listbox">
          {hits.map((n, i) => (
            <li key={n.id}>
              <button onMouseDown={(e) => { e.preventDefault(); pick(n); }} onMouseEnter={() => setCur(i)} role="option" aria-selected={i === cur}
                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px]', i === cur ? 'bg-foreground/[0.08] text-foreground' : 'text-foreground/80')}>
                <TypeGlyph n={n} /><span className="min-w-0 flex-1 truncate">{n.label}</span><span className="text-[11px] text-muted-foreground">{TYPE_SINGULAR[n.type]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PanelHead({ eyebrow, title, onClose, children, small }: { eyebrow: React.ReactNode; title: React.ReactNode; onClose?: () => void; children?: React.ReactNode; small?: boolean }) {
  return (
    <div className="border-b border-border/70 px-4 pt-3.5 pb-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{eyebrow}</p>
          <h3 className={cn('mt-1 text-foreground', small ? 'text-[13.5px] leading-relaxed' : 'font-serif text-[19px] leading-snug')}>{title}</h3>
        </div>
        {onClose && <IconBtn label="Close" onClick={onClose} className="-mt-1 -mr-1.5 size-7"><X className="size-4" /></IconBtn>}
      </div>
      {children}
    </div>
  );
}

function QuoteCard({ quote, where, verified, onOpen }: { quote: string; where: string; verified: boolean; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="group block w-full rounded-lg border border-border/70 bg-foreground/[0.03] px-3 py-2 text-left transition-colors hover:border-[var(--graph-accent)]/30 hover:bg-foreground/[0.05]">
      <p className="text-[12.5px] leading-relaxed text-foreground/85"><Quote className="mr-1 inline size-3 -translate-y-px text-[var(--graph-accent)]/70" />{quote.replace(/\s+/g, ' ').slice(0, 280)}</p>
      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {verified && <ShieldCheck className="size-3 text-ok" aria-label="Verified against the source" />}
        <span className="min-w-0 flex-1 truncate">{where}</span>
        <ArrowRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
      </p>
    </button>
  );
}

function Inspector({ node, byId, adjacency, graph, docTitle, onClose, onOpenDoc, onPick, onAsk }: {
  node: GraphNode; byId: Map<string, GraphNode>; adjacency: Map<string, { e: GraphEdge; other: string }[]>; graph: MatterGraph;
  docTitle: (s: string) => string; onClose: () => void; onOpenDoc: (s: string) => void; onPick: (id: string) => void; onAsk: () => void;
}) {
  const links = (adjacency.get(node.id) || []).filter((x) => x.e.kind !== 'mentions' || node.type === 'document');
  const mentionedIn = node.type === 'document' ? [] : node.sources;
  const groups = new Map<string, { e: GraphEdge; other: string }[]>();
  for (const l of links) {
    const other = byId.get(l.other);
    if (!other) continue;
    const key = node.type === 'document' && l.e.kind === 'mentions' ? `Names · ${TYPE_LABEL[other.type]}` : l.e.source === node.id ? l.e.label : `${l.e.label} (by)`;
    (groups.get(key) || groups.set(key, []).get(key)!).push(l);
  }
  const community = graph.communities.find((c) => c.id === node.community);
  const insights = graph.insights.filter((i) => i.nodes.includes(node.id));
  const docLinks = node.type === 'document' ? graph.edges.filter((e) => e.kind === 'shares' && (e.source === node.id || e.target === node.id)).sort((a, b) => b.weight - a.weight) : [];
  return (
    <>
      <PanelHead eyebrow={<><TypeGlyph n={node} />{TYPE_SINGULAR[node.type]}{node.tag && node.type !== 'issue' ? ` · ${node.tag}` : ''}{node.date ? ` · ${fmtDate(node.date)}` : ''}</>} title={node.label} onClose={onClose}>
        {node.aliases.length > 0 && <p className="mt-1 text-[12px] text-muted-foreground">Also: {node.aliases.slice(0, 4).join(' · ')}</p>}
        {node.summary && <p className="mt-2 text-[13px] leading-relaxed text-foreground/75">{dedash(node.summary)}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <StageBtn primary className="h-8 px-3 text-[12.5px]" onClick={onAsk}><LisaGlyph className="size-3.5" /> Ask Nyaya Setu</StageBtn>
          {node.type === 'document' && node.ref && <StageBtn className="h-8 px-3 text-[12.5px]" onClick={() => onOpenDoc(node.ref!)}><FileText className="size-3.5" /> Open document</StageBtn>}
        </div>
      </PanelHead>
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 [scrollbar-color:color-mix(in_oklab,var(--foreground)_15%,transparent)_transparent] [scrollbar-width:thin]">
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="links" value={links.length} />
          <Stat label={node.type === 'document' ? 'linked docs' : 'documents'} value={node.type === 'document' ? docLinks.length : mentionedIn.length} />
          <Stat label="bridge score" value={Math.round(node.centrality * 100)} />
        </div>
        {community && graph.communities.length > 1 && (
          <p className="flex items-start gap-2 text-[12px] leading-snug text-foreground/55"><span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: COMMUNITY_TINT[community.id % COMMUNITY_TINT.length] }} /><span><span className="text-foreground/80">{community.label}.</span> {dedash(community.summary)}</span></p>
        )}
        {insights.length > 0 && (
          <Section title="In Nyaya Setu's findings">
            {insights.map((i) => { const M = INSIGHT_META[i.kind]; return <p key={i.id} className="flex gap-2 text-[12.5px] leading-snug text-foreground/80"><M.icon className={cn('mt-0.5 size-3.5 shrink-0', M.tone)} />{i.title}</p>; })}
          </Section>
        )}
        {node.evidence.length > 0 && (
          <Section title="What the record says">
            {node.evidence.map((e, k) => <QuoteCard key={k} quote={e.quote} where={`${docTitle(e.source)} · ${e.locator}`} verified={e.verified} onOpen={() => onOpenDoc(e.source)} />)}
          </Section>
        )}
        {docLinks.length > 0 && (
          <Section title="Shares with other documents">
            {docLinks.map((e) => { const o = byId.get(e.source === node.id ? e.target : e.source)!; return (
              <button key={e.id} onClick={() => onPick(o.id)} className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-left text-[12.5px] hover:bg-foreground/[0.05]">
                <TypeGlyph n={o} /><span className="min-w-0 flex-1"><span className="text-foreground">{o.label}</span><span className="block text-[11.5px] text-muted-foreground">{e.label}</span></span>
              </button>); })}
          </Section>
        )}
        {[...groups].map(([label, ls]) => (
          <Section key={label} title={label}>
            {ls.slice(0, 14).map(({ e, other }) => {
              const o = byId.get(other)!;
              return (
                <div key={e.id} className="rounded-md">
                  <button onClick={() => onPick(o.id)} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[13px] text-foreground hover:bg-foreground/[0.05]">
                    <TypeGlyph n={o} /><span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {e.evidence.some((x) => x.verified) && <ShieldCheck className="size-3 shrink-0 text-ok" aria-label="Verified" />}
                  </button>
                  {e.evidence[0] && e.kind !== 'mentions' && (
                    <button onClick={() => onOpenDoc(e.evidence[0].source)} className="ml-5 block text-left text-[11.5px] leading-snug text-muted-foreground hover:text-foreground/75">
                      &ldquo;{e.evidence[0].quote.replace(/\s+/g, ' ').slice(0, 140)}&rdquo; <span className="text-muted-foreground">{docTitle(e.evidence[0].source)}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </Section>
        ))}
        {mentionedIn.length > 0 && (
          <Section title="Named in">
            {mentionedIn.map((s) => (
              <button key={s} onClick={() => onOpenDoc(s)} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[12.5px] text-foreground/80 hover:bg-foreground/[0.05] hover:text-foreground">
                <TypeGlyph n={{ type: 'document' }} /><span className="min-w-0 flex-1 truncate">{docTitle(s)}</span><ArrowRight className="size-3 text-muted-foreground" />
              </button>
            ))}
          </Section>
        )}
        <p className="pt-1 text-[11.5px] text-muted-foreground"><Route className="mr-1 inline size-3" />Shift-click another node to trace how it connects to this one.</p>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/70 bg-foreground/[0.03] py-2">
      <p className="font-serif text-[20px] leading-none text-foreground tabular-nums">{value}</p>
      <p className="mt-1 text-[10.5px] tracking-wide text-muted-foreground uppercase">{label}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="mb-1.5 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{title}</h4>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function PathPanel({ path, byId, adjacency, docTitle, onOpenDoc, onClose, onAsk }: {
  path: string[]; byId: Map<string, GraphNode>; adjacency: Map<string, { e: GraphEdge; other: string }[]>;
  docTitle: (s: string) => string; onOpenDoc: (s: string) => void; onClose: () => void; onAsk: () => void;
}) {
  const a = byId.get(path[0])!, b = byId.get(path[path.length - 1])!;
  return (
    <>
      <PanelHead eyebrow={<><Route className="size-3" />Connection · {path.length - 1} step{path.length > 2 ? 's' : ''}</>} title={<>{a.label} <span className="text-muted-foreground">to</span> {b.label}</>} onClose={onClose}>
        <div className="mt-3"><StageBtn primary className="h-8 px-3 text-[12.5px]" onClick={onAsk}><LisaGlyph className="size-3.5" /> Ask Nyaya Setu what this chain means</StageBtn></div>
      </PanelHead>
      <ol className="flex-1 overflow-y-auto px-4 py-4 [scrollbar-width:thin]">
        {path.map((id, i) => {
          const n = byId.get(id)!;
          const e = i < path.length - 1 ? adjacency.get(id)?.find((x) => x.other === path[i + 1])?.e : undefined;
          return (
            <li key={id} className="relative pl-6">
              <span className="absolute top-1.5 left-0.5"><TypeGlyph n={n} /></span>
              {i < path.length - 1 && <span className="absolute top-5 bottom-0 left-[6px] w-px bg-gradient-to-b from-[var(--graph-accent)]/60 to-[var(--graph-accent)]/10" aria-hidden />}
              <p className="text-[13.5px] font-medium text-foreground">{n.label}</p>
              <p className="text-[11px] text-muted-foreground">{TYPE_SINGULAR[n.type]}{n.date ? ` · ${fmtDate(n.date)}` : ''}</p>
              {e && (
                <div className="my-2.5 space-y-1.5">
                  <p className="flex items-center gap-1.5 text-[12px] text-[var(--graph-accent)]"><CornerDownRight className="size-3" />{e.source === id ? e.label : `${e.label} (reverse)`}</p>
                  {e.evidence[0] && <QuoteCard quote={e.evidence[0].quote} where={`${docTitle(e.evidence[0].source)} · ${e.evidence[0].locator}`} verified={e.evidence[0].verified} onOpen={() => onOpenDoc(e.evidence[0].source)} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function InsightsPanel({ graph, active, focusNodes, onActivate, onClearFocus, onAsk, byId }: {
  graph: MatterGraph; rec: GraphRecord; active: string | null; focusNodes: string[] | null; onActivate: (i: Insight) => void; onClearFocus: () => void;
  onAsk: (i: Insight) => void; byId: Map<string, GraphNode>;
}) {
  const list = [...graph.insights].sort((a, b) => WEIGHT_ORDER[a.weight] - WEIGHT_ORDER[b.weight]);
  const s = graph.stats;
  return (
    <>
      <PanelHead eyebrow={<><LisaGlyph className="size-3.5" diamondClassName="text-[var(--graph-accent)]" />Nyaya Setu&rsquo;s reading of the graph</>} title={graph.headline || 'Knowledge graph'} small>
        <p className="mt-2 text-[11.5px] text-muted-foreground">{s.documents} documents · {s.entities} entities · {s.relations} relations · {s.verified_pct}% of links verified · built {relTime(graph.built_at)}</p>
      </PanelHead>
      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3 [scrollbar-width:thin]">
        {focusNodes && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--graph-accent)]/30 bg-[var(--graph-accent)]/10 px-3 py-2 text-[12.5px] text-[var(--graph-accent)]">
            <Waypoints className="size-3.5 shrink-0" /><span className="flex-1">Showing the {focusNodes.length} nodes Nyaya Setu explored for its answer.</span>
            <button onClick={onClearFocus} className="font-medium hover:underline">Clear</button>
          </div>
        )}
        {!list.length && <p className="px-1 py-6 text-center text-[13px] text-muted-foreground">No cross-document findings yet. Explore the graph, or rebuild after adding documents.</p>}
        {list.map((i) => {
          const M = INSIGHT_META[i.kind];
          const on = active === i.id;
          return (
            <div key={i.id} className={cn('rounded-lg border transition-colors', on ? 'border-[var(--graph-accent)]/40 bg-foreground/[0.06]' : 'border-border/70 bg-foreground/[0.025] hover:bg-foreground/[0.045]')}>
              <button onClick={() => onActivate(i)} aria-expanded={on} className="w-full px-3 py-2.5 text-left">
                <p className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-[0.06em] uppercase">
                  <M.icon className={cn('size-3.5', M.tone)} /><span className={M.tone}>{M.label}</span>
                  {i.weight === 'high' && <span className="ml-auto rounded bg-foreground/[0.07] px-1.5 py-px text-[9.5px] text-foreground/60">Key</span>}
                </p>
                <p className="mt-1 text-[13.5px] leading-snug font-medium text-foreground">{i.title}</p>
                {on && <p className="mt-1.5 text-[12.5px] leading-relaxed whitespace-pre-line text-foreground/70">{i.detail}</p>}
              </button>
              {on && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 px-3 py-2">
                  {i.nodes.slice(0, 6).map((nid) => { const n = byId.get(nid); return n ? <span key={nid} className="inline-flex max-w-[150px] items-center gap-1 rounded bg-foreground/[0.05] px-1.5 py-0.5 text-[11px] text-foreground/70"><TypeGlyph n={n} /><span className="truncate">{n.label}</span></span> : null; })}
                  <button onClick={() => onAsk(i)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-[var(--graph-accent)] hover:underline"><LisaGlyph className="size-3.5" /> Ask Nyaya Setu</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="border-t border-border/70 px-4 py-2.5 text-[11px] text-muted-foreground">{graph.communities.length} cluster{graph.communities.length === 1 ? '' : 's'} · quotes checked word for word against the source</p>
    </>
  );
}
