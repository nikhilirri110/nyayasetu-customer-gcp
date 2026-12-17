'use client';
// The knowledge graph stage: a force layout drawn on canvas. Three lenses over
// the same nodes (network, documents, timeline) morph into each other; focus
// dims everything but the neighbourhood, and highlighted links carry a slow
// pulse so the eye follows the chain. Pan, zoom and drag are native.
import * as React from 'react';
import {
  forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY,
  type Simulation, type SimulationLinkDatum, type SimulationNodeDatum,
} from 'd3-force';
import { polygonHull } from 'd3-polygon';
import type { GraphEdge, GraphNode, Lens } from './types';
import { TYPE_COLOR } from './types';
import { nodeRGB, rgba, usePalette, type Palette } from './palette';

type SimNode = SimulationNodeDatum & { id: string; n: GraphNode; r: number; tx?: number; ty?: number; dx?: number; dy?: number };
type SimLink = SimulationLinkDatum<SimNode> & { e: GraphEdge };

export interface CanvasHandle {
  fit: (ids?: string[], pad?: number) => void;
  zoom: (factor: number) => void;
  screenOf: (id: string) => { x: number; y: number } | null;
}

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  communityLabels: Map<number, string>;
  lens: Lens;
  hidden: Set<string>;
  selected: string | null;
  highlight: { nodes: Set<string>; edges: Set<string> } | null;
  onSelect: (id: string | null, e: { shift: boolean; double: boolean }) => void;
  onHover: (id: string | null) => void;
  onFrame?: () => void;
}

const WORLD_W = 1600;
const TIMED = new Set(['document', 'event', 'claim', 'issue', 'law', 'asset']);
const LANES: Record<string, number> = { document: -220, issue: -150, event: -60, claim: 20, person: 100, organization: 160, law: 220, place: 280, asset: 330 };

function radius(n: GraphNode, lens: Lens) {
  if (n.type === 'document') return lens === 'documents' ? 11 + Math.min(10, n.degree * 0.35) : 9;
  if (n.type === 'issue') return 7.5;
  return 4.5 + 11 * Math.sqrt(n.centrality) + Math.min(4, n.degree * 0.35);
}

function visibleIn(n: GraphNode, lens: Lens) {
  if (lens === 'documents') return n.type === 'document';
  // People carry dates of birth and organisations founding dates: not case events.
  if (lens === 'timeline') return !!n.date && TIMED.has(n.type) && !Number.isNaN(Date.parse(n.date));
  return true;
}
function edgeIn(e: GraphEdge, lens: Lens) {
  if (lens === 'documents') return e.kind === 'shares' || e.kind === 'refers_to';
  return e.kind !== 'shares';
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export const GraphCanvas = React.forwardRef<CanvasHandle, Props>(function GraphCanvas(props, ref) {
  const { nodes, edges, lens, hidden, selected, highlight, communityLabels } = props;
  const wrap = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const sim = React.useRef<Simulation<SimNode, SimLink> | null>(null);
  const simNodes = React.useRef(new Map<string, SimNode>());
  const view = React.useRef({ k: 1, x: 0, y: 0 });
  const tween = React.useRef<{ from: { k: number; x: number; y: number }; to: { k: number; x: number; y: number }; t0: number; ms: number } | null>(null);
  const size = React.useRef({ w: 800, h: 600, dpr: 1 });
  const hover = React.useRef<string | null>(null);
  const born = React.useRef(performance.now());
  const dirty = React.useRef(true);
  const touched = React.useRef(false);
  const morph = React.useRef<{ from: Map<string, { x: number; y: number }>; t0: number; ms: number } | null>(null);
  const lastLens = React.useRef<Lens | null>(null);
  const cb = React.useRef(props);
  cb.current = props;
  const palette = usePalette();
  const state = React.useRef({ lens, hidden, selected, highlight, communityLabels, palette });
  state.current = { lens, hidden, selected, highlight, communityLabels, palette };
  React.useEffect(() => { dirty.current = true; }, [selected, highlight, hidden, communityLabels, palette]);

  const visible = React.useMemo(() => nodes.filter((n) => visibleIn(n, lens) && !hidden.has(n.type)), [nodes, lens, hidden]);
  const visibleIds = React.useMemo(() => new Set(visible.map((n) => n.id)), [visible]);
  const links = React.useMemo(() => edges.filter((e) => edgeIn(e, lens) && visibleIds.has(e.source) && visibleIds.has(e.target)), [edges, lens, visibleIds]);

  // timeline scale (world x)
  const timeScale = React.useMemo(() => {
    const ds = nodes.filter((n) => visibleIn(n, 'timeline')).map((n) => Date.parse(n.date!)).sort((a, b) => a - b);
    if (!ds.length) return null;
    // Old outliers (a 2019 prior conviction in a 2026 matter) sit at the left edge
    // instead of squeezing the case into a sliver.
    let lo = ds[Math.floor(ds.length * 0.12)], hi = ds[ds.length - 1];
    if (hi - ds[0] < 400 * 864e5) lo = ds[0];
    if (hi - lo < 86400000 * 2) { lo -= 86400000 * 3; hi += 86400000 * 3; }
    const pad = (hi - lo) * 0.06;
    lo -= pad; hi += pad;
    return { lo, hi, x: (d: number) => -WORLD_W / 2 + ((Math.max(lo - (hi - lo) * 0.04, d) - lo) / (hi - lo)) * WORLD_W };
  }, [nodes]);

  // ── simulation ──────────────────────────────────────────────────────────
  React.useEffect(() => {
    const comms = [...new Set(visible.map((n) => n.community))].sort((a, b) => a - b);
    const R = comms.length > 1 ? 230 + 120 * Math.sqrt(comms.length) : 0;
    const center = new Map(comms.map((c, i) => [c, { x: Math.cos((i / comms.length) * Math.PI * 2 - Math.PI / 2) * R, y: Math.sin((i / comms.length) * Math.PI * 2 - Math.PI / 2) * R * 0.72 }]));
    // Same lens, same nodes (a refresh): reheat gently and keep the camera.
    const warm = lastLens.current === lens && visible.length > 0 && visible.every((n) => simNodes.current.has(n.id));
    // First sight of these nodes: lay them out before the first frame so the graph opens composed.
    const fresh = visible.filter((n) => !simNodes.current.has(n.id)).length > visible.length / 2;
    lastLens.current = lens;
    const list: SimNode[] = visible.map((n) => {
      const prev = simNodes.current.get(n.id);
      const c = center.get(n.community) || { x: 0, y: 0 };
      const sn: SimNode = prev || { id: n.id, n, r: 0, x: c.x + (Math.random() - 0.5) * 40, y: c.y + (Math.random() - 0.5) * 40 };
      sn.n = n;
      sn.r = radius(n, lens);
      sn.fx = null; sn.fy = null;
      if (lens === 'timeline' && timeScale && n.date) { sn.tx = timeScale.x(Date.parse(n.date)); sn.ty = LANES[n.type] ?? 0; }
      else { sn.tx = c.x; sn.ty = c.y; }
      return sn;
    });
    simNodes.current = new Map(list.map((s) => [s.id, s]));
    const byId = simNodes.current;
    const ls: SimLink[] = links.map((e) => ({ source: byId.get(e.source)!, target: byId.get(e.target)!, e }));
    sim.current?.stop();
    const s = forceSimulation<SimNode, SimLink>(list)
      .force('link', forceLink<SimNode, SimLink>(ls).id((d) => d.id)
        .distance((l) => lens === 'documents' ? 150 - Math.min(60, l.e.weight * 8) : l.e.kind === 'mentions' ? 110 : l.e.kind === 'raised_in' || l.e.kind === 'related' ? 80 : 58)
        .strength((l) => lens === 'timeline' ? 0.02 : l.e.kind === 'mentions' ? 0.035 : (l.source as SimNode).n.community === (l.target as SimNode).n.community ? 0.55 : 0.07))
      .force('charge', forceManyBody<SimNode>().strength((d) => lens === 'timeline' ? -40 : -170 - d.r * 18).distanceMax(640))
      .force('collide', forceCollide<SimNode>().radius((d) => d.r + (lens === 'timeline' ? 5 : 9)).strength(0.9))
      .force('x', forceX<SimNode>((d) => d.tx ?? 0).strength(lens === 'timeline' ? 0.9 : comms.length > 1 ? 0.16 : 0.03))
      .force('y', forceY<SimNode>((d) => d.ty ?? 0).strength(lens === 'timeline' ? 0.35 : comms.length > 1 ? 0.16 : 0.03))
      .alpha(warm ? 0.35 : 0.9).alphaDecay(0.035).velocityDecay(0.38);
    s.on('tick', () => { dirty.current = true; });
    sim.current = s;
    if (!warm) born.current = fresh ? performance.now() : born.current;
    if (!warm) touched.current = false;
    // Lay out before drawing (works in background tabs too), then morph from
    // where each node was to where it lands: lens switches read as one motion.
    if (!warm) {
      const from = new Map(list.map((n) => [n.id, { x: n.x!, y: n.y! }]));
      s.stop();
      for (let i = 0; i < 300 && s.alpha() > 0.02; i++) s.tick();
      if (!fresh) morph.current = { from, t0: performance.now(), ms: 850 };
      fitTo(undefined, 48, fresh ? 0 : 850);
      s.alpha(0.05).restart();
    }
    const settle = () => { if (!touched.current && !state.current.highlight && !state.current.selected && !warm) fitTo(undefined, 48, 900); };
    s.on('end', settle);
    return () => { s.on('end', null); s.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, links, lens, timeScale]);

  // ── camera ─────────────────────────────────────────────────────────────
  const fitTo = React.useCallback((ids?: string[], pad = 60, ms = 700) => {
    const pts = (ids?.length ? ids.map((i) => simNodes.current.get(i)).filter(Boolean) as SimNode[] : [...simNodes.current.values()]);
    if (!pts.length) return;
    if (wrap.current?.clientWidth) size.current = { ...size.current, w: wrap.current.clientWidth, h: wrap.current.clientHeight };
    const xs = pts.map((p) => p.x!), ys = pts.map((p) => p.y!);
    const minX = Math.min(...xs) - 40, maxX = Math.max(...xs) + 40, minY = Math.min(...ys) - 40, maxY = Math.max(...ys) + 40;
    const { w, h } = size.current;
    // Leave room for the side panel (right, 372px) and the top bar on wide stages.
    const right = w >= 1024 ? 372 : 0, top = 48;
    const aw = w - right, ah = h - top;
    const k = Math.max(0.2, Math.min(ids?.length === 1 ? 1.8 : 2.2, Math.min((aw - pad * 2) / (maxX - minX), (ah - pad * 2) / (maxY - minY))));
    const to = { k, x: aw / 2 - ((minX + maxX) / 2) * k, y: top + ah / 2 - ((minY + maxY) / 2) * k };
    if (ms <= 0) { view.current = to; tween.current = null; } else tween.current = { from: { ...view.current }, to, t0: performance.now(), ms };
    dirty.current = true;
  }, []);

  React.useImperativeHandle(ref, () => ({
    fit: (ids, pad) => fitTo(ids, pad),
    zoom: (f) => {
      const { w, h } = size.current;
      const v = view.current;
      const k = Math.max(0.15, Math.min(5, v.k * f));
      tween.current = { from: { ...v }, to: { k, x: w / 2 - ((w / 2 - v.x) / v.k) * k, y: h / 2 - ((h / 2 - v.y) / v.k) * k }, t0: performance.now(), ms: 280 };
    },
    screenOf: (id) => {
      const p = simNodes.current.get(id);
      if (!p) return null;
      const v = view.current;
      return { x: p.x! * v.k + v.x, y: p.y! * v.k + v.y };
    },
  }), [fitTo]);

  // ── resize ─────────────────────────────────────────────────────────────
  React.useEffect(() => {
    const el = wrap.current, c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth, h = el.clientHeight;
      const changed = w !== size.current.w || h !== size.current.h;
      size.current = { w, h, dpr };
      if (changed && !touched.current && !state.current.highlight && !state.current.selected) fitTo(undefined, 48, 0);
      c.width = w * dpr; c.height = h * dpr;
      c.style.width = `${w}px`; c.style.height = `${h}px`;
      dirty.current = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitTo]);

  // ── draw loop ──────────────────────────────────────────────────────────
  React.useEffect(() => {
    let raf = 0;
    const font = getComputedStyle(document.body).fontFamily || 'system-ui';
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const st = state.current;
      const P = st.palette as Palette | null;
      if (!P) return;
      // display positions (morphing between lenses)
      const mo = morph.current;
      const mt = mo ? ease(Math.min(1, (now - mo.t0) / mo.ms)) : 1;
      for (const sn of simNodes.current.values()) {
        const f = mo?.from.get(sn.id);
        sn.dx = f ? f.x + (sn.x! - f.x) * mt : sn.x!;
        sn.dy = f ? f.y + (sn.y! - f.y) * mt : sn.y!;
      }
      if (mo && mt >= 1) morph.current = null;
      const animating = !!mo || !!st.highlight || !!st.selected || !!tween.current || now - born.current < 1200 || (sim.current?.alpha() || 0) > 0.012;
      if (!dirty.current && !animating) return;
      dirty.current = false;
      if (tween.current) {
        const tw = tween.current;
        const t = Math.min(1, (now - tw.t0) / tw.ms);
        const e = ease(t);
        view.current = { k: tw.from.k + (tw.to.k - tw.from.k) * e, x: tw.from.x + (tw.to.x - tw.from.x) * e, y: tw.from.y + (tw.to.y - tw.from.y) * e };
        if (t >= 1) tween.current = null;
      }
      const c = canvas.current;
      if (!c) return;
      const ctx = c.getContext('2d')!;
      const { w, h, dpr } = size.current;
      const v = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const intro = Math.min(1, (now - born.current) / 900);
      const hl = st.highlight;
      const focus = hover.current || st.selected;
      const nb = new Set<string>();
      if (focus && !hl) {
        nb.add(focus);
        for (const l of links) { if (l.source === focus) nb.add(l.target); if (l.target === focus) nb.add(l.source); }
      }
      const lit = (id: string) => hl ? hl.nodes.has(id) : focus ? nb.has(id) : true;
      const litEdge = (e: GraphEdge) => hl ? hl.edges.has(e.id) || (hl.nodes.has(e.source) && hl.nodes.has(e.target) && e.kind !== 'mentions') : focus ? (e.source === focus || e.target === focus) : false;
      const dimAny = !!hl || !!focus;

      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.scale(v.k, v.k);

      // timeline axis
      if (st.lens === 'timeline' && timeScale) {
        const span = timeScale.hi - timeScale.lo;
        const step = span > 3 * 365 * 864e5 ? 'year' : span > 120 * 864e5 ? 'month' : span > 20 * 864e5 ? 'week' : 'day';
        const d = new Date(timeScale.lo);
        d.setHours(0, 0, 0, 0);
        if (step === 'month' || step === 'year') d.setDate(1);
        if (step === 'year') d.setMonth(0);
        ctx.font = `500 ${11 / Math.max(0.6, v.k)}px ${font}`;
        ctx.textAlign = 'center';
        for (let i = 0; i < 400 && d.getTime() <= timeScale.hi; i++) {
          const x = timeScale.x(d.getTime());
          if (d.getTime() >= timeScale.lo) {
            ctx.strokeStyle = rgba(P.fg, 0.07);
            ctx.lineWidth = 1 / v.k;
            ctx.beginPath(); ctx.moveTo(x, -300); ctx.lineTo(x, 380); ctx.stroke();
            ctx.fillStyle = rgba(P.fg, 0.45);
            ctx.fillText(step === 'year' ? String(d.getFullYear()) : d.toLocaleDateString(undefined, step === 'month' ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' }), x, 400);
          }
          if (step === 'year') d.setFullYear(d.getFullYear() + 1);
          else if (step === 'month') d.setMonth(d.getMonth() + 1);
          else d.setDate(d.getDate() + (step === 'week' ? 7 : 1));
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = rgba(P.fg, 0.35);
        for (const [t, y] of Object.entries(LANES)) if (visible.some((n) => n.type === t)) ctx.fillText(t === 'claim' ? 'CLAIMS' : `${t.toUpperCase()}S`.replace('PERSONS', 'PEOPLE'), -WORLD_W / 2 - 190, y + 4);
      }

      // community halos
      if (st.lens === 'network') {
        const groups = new Map<number, [number, number][]>();
        for (const s of simNodes.current.values()) {
          if (s.n.type === 'document' && simNodes.current.size > 12) continue;
          const arr = groups.get(s.n.community) || [];
          const p = 22 + s.r;
          for (let a = 0; a < 8; a++) arr.push([s.dx! + Math.cos((a / 8) * Math.PI * 2) * p, s.dy! + Math.sin((a / 8) * Math.PI * 2) * p]);
          groups.set(s.n.community, arr);
        }
        if (groups.size > 1) for (const [cid, pts] of groups) {
          const hull = pts.length >= 24 ? polygonHull(pts) : null;
          if (!hull) continue;
          const tint = P.tints[cid % P.tints.length];
          ctx.beginPath();
          for (let i = 0; i < hull.length; i++) {
            const a = hull[i], b = hull[(i + 1) % hull.length];
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
            if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(a[0], a[1], mx, my);
          }
          const a0 = hull[0], b0 = hull[1 % hull.length];
          ctx.quadraticCurveTo(a0[0], a0[1], (a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2);
          ctx.closePath();
          ctx.fillStyle = rgba(tint, dimAny ? 0.025 : P.dark ? 0.05 : 0.06);
          ctx.fill();
          ctx.strokeStyle = rgba(tint, dimAny ? 0.07 : P.dark ? 0.17 : 0.22);
          ctx.lineWidth = 1 / v.k;
          ctx.stroke();
          const label = st.communityLabels.get(cid);
          if (label && v.k > 0.35) {
            const top = hull.reduce((m, p) => (p[1] < m[1] ? p : m), hull[0]);
            const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length;
            ctx.font = `600 ${10.5 / Math.max(0.7, v.k)}px ${font}`;
            ctx.textAlign = 'center';
            ctx.fillStyle = rgba(tint, dimAny ? 0.35 : 0.8);
            ctx.fillText(label.toUpperCase().split('').join(' '), cx, top[1] - 8 / v.k);
            ctx.textAlign = 'left';
          }
        }
      }

      // edges
      const tSec = now / 1000;
      for (const e of links) {
        const a = simNodes.current.get(e.source), b = simNodes.current.get(e.target);
        if (!a || !b) continue;
        const on = litEdge(e);
        const dx = b.dx! - a.dx!, dy = b.dy! - a.dy!;
        const len = Math.hypot(dx, dy) || 1;
        const bend = e.kind === 'mentions' || st.lens === 'documents' ? 0.08 : 0.16;
        const cx = (a.dx! + b.dx!) / 2 - dy * bend, cy = (a.dy! + b.dy!) / 2 + dx * bend;
        let alpha = e.kind === 'mentions' ? 0.07 : st.lens === 'documents' ? 0.14 + Math.min(0.3, e.weight * 0.04) : e.kind === 'contradicts' ? 0.5 : 0.2;
        if (dimAny) alpha = on ? 0.85 : 0.025;
        alpha *= intro;
        ctx.beginPath();
        ctx.moveTo(a.dx!, a.dy!);
        ctx.quadraticCurveTo(cx, cy, b.dx!, b.dy!);
        const col = e.kind === 'contradicts' ? P.node.high : on ? P.accent : P.fg;
        ctx.strokeStyle = rgba(col, on || e.kind === 'contradicts' ? alpha : alpha * (P.dark ? 1 : 1.25));
        ctx.lineWidth = (on ? 1.6 : st.lens === 'documents' ? 0.8 + Math.min(4, e.weight * 0.5) : e.kind === 'mentions' ? 0.6 : 1) / Math.sqrt(v.k);
        if (e.kind === 'contradicts' || (e.kind === 'related' && !on)) ctx.setLineDash([4 / v.k, 4 / v.k]);
        ctx.stroke();
        ctx.setLineDash([]);
        // pulse travelling along lit links
        if (on && len > 20) {
          for (const off of [0, 0.5]) {
            const t = (tSec * 0.45 + off + (e.id.length % 7) / 7) % 1;
            const it = 1 - t;
            const px = it * it * a.dx! + 2 * it * t * cx + t * t * b.dx!;
            const py = it * it * a.dy! + 2 * it * t * cy + t * t * b.dy!;
            ctx.beginPath();
            ctx.arc(px, py, 2.1 / Math.sqrt(v.k), 0, Math.PI * 2);
            ctx.fillStyle = rgba(P.accent, 0.95 * Math.sin(t * Math.PI));
            ctx.fill();
          }
        }
        // relation label on lit links
        if (on && e.kind !== 'mentions' && v.k > 0.55 && st.lens !== 'documents') {
          const mx = 0.25 * a.dx! + 0.5 * cx + 0.25 * b.dx!, my = 0.25 * a.dy! + 0.5 * cy + 0.25 * b.dy!;
          ctx.font = `italic 500 ${10 / v.k}px ${font}`;
          const tw = ctx.measureText(e.label).width;
          ctx.fillStyle = rgba(P.bg, 0.88);
          ctx.fillRect(mx - tw / 2 - 4 / v.k, my - 8 / v.k, tw + 8 / v.k, 13 / v.k);
          ctx.fillStyle = rgba(P.accent, 1);
          ctx.textAlign = 'center';
          ctx.fillText(e.label, mx, my + 2 / v.k);
          ctx.textAlign = 'left';
        }
      }

      // nodes
      const order = [...simNodes.current.values()].sort((a, b) => (lit(a.id) ? 1 : 0) - (lit(b.id) ? 1 : 0) || a.r - b.r);
      for (const s of order) {
        const n = s.n;
        const on = lit(s.id);
        const alpha = (dimAny ? (on ? 1 : 0.14) : 1) * intro;
        const r = s.r * (0.6 + 0.4 * intro);
        const color = nodeRGB(P, n);
        ctx.globalAlpha = alpha;
        // glow for bridges and focus
        if ((n.centrality > 0.35 || s.id === st.selected) && on) {
          const g = ctx.createRadialGradient(s.dx!, s.dy!, r * 0.5, s.dx!, s.dy!, r * 3.2);
          g.addColorStop(0, rgba(color, P.dark ? 0.33 : 0.25));
          g.addColorStop(1, rgba(color, 0));
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(s.dx!, s.dy!, r * 3.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.beginPath();
        if (n.type === 'document') {
          const w2 = r * 0.82, h2 = r * 1.05, f = r * 0.38;
          ctx.moveTo(s.dx! - w2, s.dy! - h2);
          ctx.lineTo(s.dx! + w2 - f, s.dy! - h2);
          ctx.lineTo(s.dx! + w2, s.dy! - h2 + f);
          ctx.lineTo(s.dx! + w2, s.dy! + h2);
          ctx.lineTo(s.dx! - w2, s.dy! + h2);
          ctx.closePath();
        } else if (n.type === 'issue') {
          ctx.moveTo(s.dx!, s.dy! - r * 1.25); ctx.lineTo(s.dx! + r * 1.25, s.dy!); ctx.lineTo(s.dx!, s.dy! + r * 1.25); ctx.lineTo(s.dx! - r * 1.25, s.dy!); ctx.closePath();
        } else if (n.type === 'law') {
          for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; const px = s.dx! + Math.cos(a) * r * 1.08, py = s.dy! + Math.sin(a) * r * 1.08; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
          ctx.closePath();
        } else ctx.arc(s.dx!, s.dy!, r, 0, Math.PI * 2);
        ctx.fillStyle = n.type === 'document' ? rgba(P.card) : rgba(color);
        ctx.fill();
        ctx.lineWidth = (n.type === 'document' ? 1.4 : 1.2) / Math.sqrt(v.k);
        ctx.strokeStyle = n.type === 'document' ? rgba(color) : rgba(P.bg, 0.9);
        ctx.stroke();
        if (n.type === 'document') {
          ctx.strokeStyle = rgba(color, 0.56);
          ctx.lineWidth = 0.9 / Math.sqrt(v.k);
          for (let i = 0; i < 3; i++) { const y = s.dy! - r * 0.35 + i * r * 0.36; ctx.beginPath(); ctx.moveTo(s.dx! - r * 0.45, y); ctx.lineTo(s.dx! + r * (i === 2 ? 0.15 : 0.45), y); ctx.stroke(); }
        }
        if (s.id === st.selected) {
          const pulse = (Math.sin(now / 380) + 1) / 2;
          ctx.beginPath();
          ctx.arc(s.dx!, s.dy!, r + 5 + pulse * 3, 0, Math.PI * 2);
          ctx.strokeStyle = rgba(P.accent, 0.5 + 0.4 * pulse);
          ctx.lineWidth = 1.5 / Math.sqrt(v.k);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // labels (greedy, most important first, no overlaps)
      const placed: [number, number, number, number][] = [];
      const cand = [...simNodes.current.values()].filter((s) => {
        if (dimAny) return lit(s.id);
        if (st.lens === 'documents' || st.lens === 'timeline') return true;
        return s.n.type === 'document' || s.n.centrality > 0.12 || s.n.degree >= 4 || v.k > 1.25 || simNodes.current.size < 40;
      }).sort((a, b) => (b.id === focus ? 1 : 0) - (a.id === focus ? 1 : 0) || b.r - a.r);
      for (const s of cand) {
        const sx = s.dx! * v.k + v.x, sy = s.dy! * v.k + v.y;
        if (sx < -100 || sx > w + 100 || sy < -40 || sy > h + 40) continue;
        const text = s.n.label.length > 42 ? s.n.label.slice(0, 40) + '…' : s.n.label;
        const fs = s.id === focus ? 12.5 : s.n.type === 'document' ? 11.5 : 11;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = `${s.id === focus || s.n.centrality > 0.35 ? 600 : 500} ${fs}px ${font}`;
        const tw = ctx.measureText(text).width;
        const lx = sx - tw / 2, ly = sy + s.r * v.k + 5;
        const box: [number, number, number, number] = [lx - 3, ly - 1, tw + 6, fs + 4];
        if (s.id !== focus && placed.some((p) => box[0] < p[0] + p[2] && box[0] + box[2] > p[0] && box[1] < p[1] + p[3] && box[1] + box[3] > p[1])) continue;
        placed.push(box);
        ctx.globalAlpha = intro;
        ctx.fillStyle = rgba(P.bg, 0.8);
        ctx.beginPath();
        ctx.roundRect(box[0], box[1], box[2], box[3], 4);
        ctx.fill();
        ctx.fillStyle = s.id === focus ? rgba(P.accent) : rgba(P.fg, s.n.type === 'document' ? 0.95 : 0.85);
        ctx.textBaseline = 'top';
        ctx.fillText(text, lx, ly + 1);
        ctx.textBaseline = 'alphabetic';
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      cb.current.onFrame?.();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [links, timeScale, visible]);

  // ── pointer ────────────────────────────────────────────────────────────
  const hit = React.useCallback((clientX: number, clientY: number) => {
    const rect = canvas.current!.getBoundingClientRect();
    const v = view.current;
    const wx = (clientX - rect.left - v.x) / v.k, wy = (clientY - rect.top - v.y) / v.k;
    let best: SimNode | null = null, bd = Infinity;
    for (const s of simNodes.current.values()) {
      const d = Math.hypot(s.x! - wx, s.y! - wy);
      if (d < s.r + 6 / v.k && d < bd) { best = s; bd = d; }
    }
    return { node: best, wx, wy };
  }, []);

  React.useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let drag: { mode: 'pan' | 'node'; id?: string; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null = null;
    let lastClick = 0, lastId: string | null = null;
    const down = (e: PointerEvent) => {
      const { node } = hit(e.clientX, e.clientY);
      c.setPointerCapture(e.pointerId);
      tween.current = null;
      touched.current = true;
      drag = { mode: node ? 'node' : 'pan', id: node?.id, sx: e.clientX, sy: e.clientY, vx: view.current.x, vy: view.current.y, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag) {
        const { node } = hit(e.clientX, e.clientY);
        const id = node?.id || null;
        if (id !== hover.current) { hover.current = id; dirty.current = true; cb.current.onHover(id); c.style.cursor = id ? 'pointer' : 'grab'; }
        return;
      }
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      if (drag.mode === 'pan') { view.current = { ...view.current, x: drag.vx + dx, y: drag.vy + dy }; c.style.cursor = 'grabbing'; }
      else if (drag.moved && drag.id) {
        const s = simNodes.current.get(drag.id)!;
        const { wx, wy } = hit(e.clientX, e.clientY);
        s.fx = wx; s.fy = wy;
        sim.current?.alphaTarget(0.25).restart();
      }
      dirty.current = true;
    };
    const up = (e: PointerEvent) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      c.style.cursor = hover.current ? 'pointer' : 'grab';
      if (d.mode === 'node' && d.id) {
        const s = simNodes.current.get(d.id)!;
        if (d.moved) { s.fx = null; s.fy = null; sim.current?.alphaTarget(0); return; }
        const now = performance.now();
        const double = lastId === d.id && now - lastClick < 320;
        lastClick = now; lastId = d.id;
        cb.current.onSelect(d.id, { shift: e.shiftKey, double });
      } else if (!d.moved) cb.current.onSelect(null, { shift: false, double: false });
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      tween.current = null;
      touched.current = true;
      const rect = c.getBoundingClientRect();
      const v = view.current;
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016));
      const k = Math.max(0.15, Math.min(5, v.k * f));
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      view.current = { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
      dirty.current = true;
    };
    const leave = () => { if (hover.current) { hover.current = null; dirty.current = true; cb.current.onHover(null); } };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointerleave', leave);
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointerleave', leave);
      c.removeEventListener('wheel', wheel);
    };
  }, [hit]);

  return (
    <div ref={wrap} className="absolute inset-0">
      <canvas ref={canvas} className="block touch-none select-none" style={{ cursor: 'grab' }} aria-label="Knowledge graph. Use the list view for a text alternative." role="img" />
    </div>
  );
});

export { TYPE_COLOR };
