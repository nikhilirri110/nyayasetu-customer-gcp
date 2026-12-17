/**
 * Accurate Anthropic cost accounting.
 *
 * We do NOT trust the SDK's `total_cost_usd` — it is 0 under the local
 * `subscription` provider and doesn't always reflect the cache-aware breakdown.
 * Instead we price the raw token usage ourselves from Anthropic's published
 * per-model rates, including the prompt-caching multipliers:
 *
 *   5-minute cache write = 1.25x base input
 *   1-hour cache write   = 2x    base input
 *   cache read (hit)     = 0.1x  base input
 *
 * Rates are USD per million tokens (MTok), from
 * https://platform.claude.com/docs/en/docs/about-claude/pricing
 * (verified 2026-06-22). Update the table when Anthropic changes pricing.
 */

export interface ModelRates {
  /** base input $/MTok */
  input: number;
  /** output $/MTok */
  output: number;
  /** 5-minute cache write $/MTok (1.25x input) */
  cacheWrite5m: number;
  /** 1-hour cache write $/MTok (2x input) */
  cacheWrite1h: number;
  /** cache read / hit $/MTok (0.1x input) */
  cacheRead: number;
}

/**
 * Default pricing table, keyed by `family-version`. USD per MTok. This is the
 * built-in fallback; the live rates can be overridden at runtime from the
 * PocketBase `global/pricing` record (see refreshPricingFromGlobal) so prices
 * can be changed without redeploying the worker.
 */
export const DEFAULT_PRICING: Record<string, ModelRates> = {
  // Claude 5 generation (Anthropic list prices, Sept 2026). Fable 5.1 cache reads
  // are 2.5% of input ($0.25/MTok); Fable 5 (non-.1) stays at 10%.
  'fable-5.1': { input: 10,   output: 50,   cacheWrite5m: 12.5,  cacheWrite1h: 20,  cacheRead: 0.25 },
  'opus-5':    { input: 5,    output: 25,   cacheWrite5m: 6.25,  cacheWrite1h: 10,  cacheRead: 0.5 },
  'sonnet-5':  { input: 2,    output: 10,   cacheWrite5m: 2.5,   cacheWrite1h: 4,   cacheRead: 0.2 },
  'fable-5':   { input: 10,   output: 50,   cacheWrite5m: 12.5,  cacheWrite1h: 20,  cacheRead: 1 },
  'mythos-5':  { input: 10,   output: 50,   cacheWrite5m: 12.5,  cacheWrite1h: 20,  cacheRead: 1 },
  'opus-4.8':  { input: 5,    output: 25,   cacheWrite5m: 6.25,  cacheWrite1h: 10,  cacheRead: 0.5 },
  'opus-4.7':  { input: 5,    output: 25,   cacheWrite5m: 6.25,  cacheWrite1h: 10,  cacheRead: 0.5 },
  'opus-4.6':  { input: 5,    output: 25,   cacheWrite5m: 6.25,  cacheWrite1h: 10,  cacheRead: 0.5 },
  'opus-4.5':  { input: 5,    output: 25,   cacheWrite5m: 6.25,  cacheWrite1h: 10,  cacheRead: 0.5 },
  'opus-4.1':  { input: 15,   output: 75,   cacheWrite5m: 18.75, cacheWrite1h: 30,  cacheRead: 1.5 },
  'opus-4':    { input: 15,   output: 75,   cacheWrite5m: 18.75, cacheWrite1h: 30,  cacheRead: 1.5 },
  'sonnet-4.6':{ input: 3,    output: 15,   cacheWrite5m: 3.75,  cacheWrite1h: 6,   cacheRead: 0.3 },
  'sonnet-4.5':{ input: 3,    output: 15,   cacheWrite5m: 3.75,  cacheWrite1h: 6,   cacheRead: 0.3 },
  'sonnet-4':  { input: 3,    output: 15,   cacheWrite5m: 3.75,  cacheWrite1h: 6,   cacheRead: 0.3 },
  'haiku-4.5': { input: 1,    output: 5,    cacheWrite5m: 1.25,  cacheWrite1h: 2,   cacheRead: 0.1 },
  'haiku-3.5': { input: 0.8,  output: 4,    cacheWrite5m: 1,     cacheWrite1h: 1.6, cacheRead: 0.08 },
};

/**
 * Map any model string (alias, dated id, Vertex `@`-suffixed id, etc.) to a
 * pricing-table key. Most specific patterns first; bare-family aliases fall
 * back to the current generation.
 */
const MATCHERS: Array<[RegExp, string]> = [
  // Order matters: most specific first. Bare family aliases ('sonnet', 'opus',
  // 'fable') resolve to the CURRENT generation, matching the Agent SDK's aliases.
  [/mythos.?5.?1/, 'fable-5.1'],
  [/mythos/, 'mythos-5'],
  [/fable.?5.?1/, 'fable-5.1'],
  [/fable.?5(?![.-]?\d)/, 'fable-5'],
  [/fable/, 'fable-5.1'],
  [/opus.?5/, 'opus-5'],
  [/opus.?4.?8/, 'opus-4.8'],
  [/opus.?4.?7/, 'opus-4.7'],
  [/opus.?4.?6/, 'opus-4.6'],
  [/opus.?4.?5/, 'opus-4.5'],
  [/opus.?4.?1/, 'opus-4.1'],
  [/opus.?4/, 'opus-4'],
  [/opus/, 'opus-5'],
  [/sonnet.?5/, 'sonnet-5'],
  [/sonnet.?4.?6/, 'sonnet-4.6'],
  [/sonnet.?4.?5/, 'sonnet-4.5'],
  [/sonnet.?4/, 'sonnet-4'],
  [/sonnet/, 'sonnet-5'],
  [/haiku.?4.?5/, 'haiku-4.5'],
  [/(3.?5.?haiku)|(haiku.?3.?5)/, 'haiku-3.5'],
  [/haiku/, 'haiku-4.5'],
];

/**
 * Live pricing table. Starts as a copy of DEFAULT_PRICING and is overlaid with
 * any overrides loaded from PocketBase. Overrides merge per-key, so the global
 * record only needs to list the models whose prices changed.
 */
let activePricing: Record<string, ModelRates> = { ...DEFAULT_PRICING };

/** Accept only well-formed, non-negative numeric rate entries. */
function sanitizeOverrides(table: unknown): Record<string, ModelRates> {
  const out: Record<string, ModelRates> = {};
  if (!table || typeof table !== 'object') return out;
  for (const [key, v] of Object.entries(table as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const r: ModelRates = {
      input: Number(o.input),
      output: Number(o.output),
      cacheWrite5m: Number(o.cacheWrite5m),
      cacheWrite1h: Number(o.cacheWrite1h),
      cacheRead: Number(o.cacheRead),
    };
    if (Object.values(r).every((n) => Number.isFinite(n) && n >= 0)) {
      out[key.toLowerCase()] = r;
    }
  }
  return out;
}

/** Replace the live table with DEFAULT_PRICING overlaid by the given overrides. */
export function setPricingOverrides(table: unknown): number {
  const overrides = sanitizeOverrides(table);
  activePricing = { ...DEFAULT_PRICING, ...overrides };
  return Object.keys(overrides).length;
}

export function ratesFor(model: string | undefined): ModelRates | undefined {
  if (!model) return undefined;
  const m = model.toLowerCase();
  for (const [re, key] of MATCHERS) {
    if (re.test(m)) return activePricing[key];
  }
  return undefined;
}

// ---- Live overrides from PocketBase (global/pricing) ----

/** Singleton record in the `global` collection holding pricing overrides. */
export const PRICING_GLOBAL_ID = 'pricing';
const PRICING_TTL_MS = 5 * 60_000;
let lastPricingLoad = 0;

/** Pull the override field out of the global record, tolerating a few shapes. */
function extractTable(rec: Record<string, unknown> | undefined): unknown {
  if (!rec) return undefined;
  return rec.models ?? rec.pricing ?? rec.data ?? rec.value;
}

/**
 * Refresh the live pricing table from PocketBase `global/pricing`, at most once
 * per TTL window. Never throws — on any error (missing record/collection,
 * network) it keeps the current table. Pass force to bypass the TTL.
 */
export async function refreshPricingFromGlobal(
  pb: { collection: (name: string) => { getOne: (id: string) => Promise<any> } },
  opts: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  if (!opts.force && now - lastPricingLoad < PRICING_TTL_MS) return;
  lastPricingLoad = now; // set first so failures also respect the TTL
  try {
    const rec = await pb.collection('global').getOne(PRICING_GLOBAL_ID);
    const table = extractTable(rec);
    if (table) {
      const n = setPricingOverrides(table);
      if (n) console.log(`[pricing] applied ${n} override(s) from global/${PRICING_GLOBAL_ID}`);
    }
  } catch {
    // No override record yet, or unreadable — keep DEFAULT_PRICING.
  }
}

/** Raw Anthropic usage (snake_case) as it appears on the SDK result message. */
export interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  } | null;
  [k: string]: unknown;
}

/** Per-model aggregate (camelCase) from the SDK result `modelUsage` map. */
export interface ModelUsageLite {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
}

const round = (n: number) => Math.round(n * 1e8) / 1e8;

/**
 * Price a single model's raw usage. Uses the exact 5m/1h cache-write split when
 * present; otherwise treats all cache-creation tokens as 5m writes (the default
 * cache TTL). Returns undefined if the model isn't in the pricing table.
 */
export function priceRawUsage(usage: RawUsage, model: string | undefined): number | undefined {
  const r = ratesFor(model);
  if (!r) return undefined;
  const baseInput = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;

  const cc = usage.cache_creation;
  let write5m: number;
  let write1h: number;
  if (cc && (cc.ephemeral_5m_input_tokens != null || cc.ephemeral_1h_input_tokens != null)) {
    write5m = cc.ephemeral_5m_input_tokens ?? 0;
    write1h = cc.ephemeral_1h_input_tokens ?? 0;
  } else {
    write5m = usage.cache_creation_input_tokens ?? 0; // assume default (5m) TTL
    write1h = 0;
  }

  const usd =
    (baseInput * r.input +
      output * r.output +
      cacheRead * r.cacheRead +
      write5m * r.cacheWrite5m +
      write1h * r.cacheWrite1h) /
    1_000_000;
  return round(usd);
}

/** Price a per-model aggregate. Cache writes are billed at the 5m rate (the
 * modelUsage map carries no TTL split). */
function priceModelUsage(u: ModelUsageLite, model: string): number | undefined {
  const r = ratesFor(model);
  if (!r) return undefined;
  const usd =
    ((u.inputTokens ?? 0) * r.input +
      (u.outputTokens ?? 0) * r.output +
      (u.cacheReadInputTokens ?? 0) * r.cacheRead +
      (u.cacheCreationInputTokens ?? 0) * r.cacheWrite5m) /
    1_000_000;
  return round(usd);
}

/**
 * Price a single model's session-wide `modelUsage` aggregate. The aggregate
 * INCLUDES research-subagent tokens (subagents that share this model collapse
 * into the same entry), so it must be the basis — pricing the main-loop-only
 * raw `usage` here would silently drop the subagent spend. The aggregate has no
 * 5m/1h cache-write split, so we bill all cache-creation at the 5m rate and add
 * the 1h premium only for the portion the raw main-loop `usage` reports as 1h
 * writes (the only TTL signal we have). Conservative: never undercounts.
 */
function priceSingleModelWithTtl(u: ModelUsageLite, model: string, raw?: RawUsage): number | undefined {
  const base = priceModelUsage(u, model);
  if (base == null) return undefined;
  const r = ratesFor(model)!;
  const write1h = raw?.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const premium = write1h > 0 ? (write1h * (r.cacheWrite1h - r.cacheWrite5m)) / 1_000_000 : 0;
  return round(base + premium);
}

/**
 * Compute the total USD cost for a finished run.
 *
 * Always price from `modelUsage` when present: it is the SESSION-WIDE per-model
 * breakdown and INCLUDES research-subagent tokens. The raw `usage` is the MAIN
 * loop only — for any run that delegated read-heavy work to a subagent on the
 * same model, pricing `usage` would drop the (often large) subagent spend and
 * undercount the bill. Subagent tokens isolated out of `usage` still land in
 * `modelUsage`, so summing that is the correct, complete figure.
 *
 * - One entry per model: sum each (subagents already folded into their model's
 *   entry). The single-model case borrows the 5m/1h cache split from raw usage.
 * - No `modelUsage` at all: fall back to pricing raw `usage` with the run model.
 *
 * Returns undefined only when no usage is pricable (unknown model + no data).
 */
export function computeRunCostUsd(args: {
  usage?: RawUsage;
  modelUsage?: Record<string, ModelUsageLite> | undefined;
  model?: string;
}): number | undefined {
  const { usage, modelUsage, model } = args;
  const entries = modelUsage ? Object.entries(modelUsage) : [];

  if (entries.length > 0) {
    let total = 0;
    let priced = false;
    for (const [m, u] of entries) {
      // Single model → refine the cache-write TTL from raw usage; multi-model →
      // raw usage can't be attributed to one model, so bill cache writes at 5m.
      const c = entries.length === 1 ? priceSingleModelWithTtl(u, m, usage) : priceModelUsage(u, m);
      if (c != null) {
        total += c;
        priced = true;
      }
    }
    if (priced) return round(total);
  }

  // No per-model breakdown — fall back to pricing the raw usage with the run model.
  if (usage && model) {
    const c = priceRawUsage(usage, model);
    if (c != null) return c;
  }

  return undefined;
}
