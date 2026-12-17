#!/usr/bin/env node
// Converts the OKLCH design tokens in app/globals.css (:root and .dark) to sRGB hex.
// Usage: node tool/oklch_to_hex.mjs [path/to/globals.css]
// Output lines: <block> --<token>: <original>  =>  #RRGGBB (or #AARRGGBB when alpha < 1)
// lib/app/theme/tokens.dart holds the pasted result. Re-run this when the web tokens change.
import { readFileSync } from "node:fs";

const file = process.argv[2] ?? new URL("../../app/globals.css", import.meta.url).pathname;
const css = readFileSync(file, "utf8");

function blockBody(selector) {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(css.indexOf("{", start) + 1, i);
  }
  throw new Error("unterminated block");
}

// OKLCH -> OKLab -> linear sRGB -> gamma sRGB (Bjorn Ottosson's matrices), clipped to the gamut.
export function oklchToRgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => {
    const c = Math.min(1, Math.max(0, v));
    const g = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(g * 255);
  });
}

const hex2 = (n) => n.toString(16).padStart(2, "0").toUpperCase();

export function toHex(value) {
  const v = value.trim();
  const m = v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/);
  if (m) {
    const [r, g, b] = oklchToRgb(Number(m[1]), Number(m[2]), Number(m[3]));
    let alpha = 1;
    if (m[4] !== undefined) alpha = m[5] ? Number(m[4]) / 100 : Number(m[4]);
    const prefix = alpha < 1 ? hex2(Math.round(alpha * 255)) : "";
    return `#${prefix}${hex2(r)}${hex2(g)}${hex2(b)}`;
  }
  const raw = v.match(/^#([0-9a-fA-F]{6})$/);
  return raw ? `#${raw[1].toUpperCase()}` : null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [name, selector] of [["light", ":root"], ["dark", ".dark"]]) {
    const body = blockBody(selector);
    for (const line of body.split("\n")) {
      const d = line.match(/^\s*--([\w-]+):\s*([^;]+);/);
      if (!d) continue;
      const hex = toHex(d[2]);
      if (hex) console.log(`${name.padEnd(5)} --${d[1].padEnd(26)} ${d[2].trim().padEnd(26)} => ${hex}`);
    }
  }
}
