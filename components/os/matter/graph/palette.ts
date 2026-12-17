'use client';
// Graph colours come from theme tokens (globals.css: --graph-*, --background,
// --foreground, --card). The canvas needs plain RGB to vary alpha, so tokens
// are resolved through a 1x1 canvas and re-read when the theme class flips.
import * as React from 'react';

export type RGB = [number, number, number];
export interface Palette {
  dark: boolean;
  fg: RGB; bg: RGB; card: RGB; accent: RGB;
  node: Record<string, RGB>;   // node types plus severities high | medium | low
  tints: RGB[];                // community halos
}

const NODE_VARS = ['document', 'person', 'organization', 'place', 'event', 'law', 'asset', 'claim', 'high', 'medium', 'low'];

export const rgba = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function resolver() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const root = getComputedStyle(document.documentElement);
  return (name: string, fallback: RGB): RGB => {
    const raw = root.getPropertyValue(name).trim();
    if (!raw) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = raw;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  };
}

export function readPalette(): Palette {
  const get = resolver();
  const bg = get('--background', [250, 249, 246]);
  const node = Object.fromEntries(NODE_VARS.map((k) => [k, get(`--graph-${k}`, [128, 128, 128])])) as Record<string, RGB>;
  return {
    dark: (bg[0] + bg[1] + bg[2]) / 3 < 128,
    fg: get('--foreground', [40, 40, 40]),
    bg,
    card: get('--card', [255, 255, 255]),
    accent: get('--graph-accent', [200, 150, 60]),
    node,
    tints: ['person', 'organization', 'place', 'event', 'law', 'claim', 'asset', 'document'].map((k) => node[k]),
  };
}

/** The current palette; updates when the light/dark class on <html> changes. */
export function usePalette(): Palette | null {
  const [p, setP] = React.useState<Palette | null>(null);
  React.useEffect(() => {
    const update = () => setP(readPalette());
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    return () => mo.disconnect();
  }, []);
  return p;
}

export function nodeRGB(p: Palette, n: { type: string; tag?: string }): RGB {
  return n.type === 'issue' ? p.node[n.tag || 'medium'] || p.node.medium : p.node[n.type] || p.fg;
}
