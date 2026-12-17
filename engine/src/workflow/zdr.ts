// Zero data retention, checked against OpenRouter's live list
// (https://openrouter.ai/api/v1/endpoints/zdr) at start and every 6 hours.
// Each OpenRouter model is pinned to named ZDR endpoints (US first); a model
// whose pinned endpoints all drop off the live list is blocked (fail closed)
// and shown in Admin. Requests also carry zdr: true and data_collection: deny,
// so OpenRouter itself refuses a non-ZDR route.

// OpenRouter renamed its ZDR endpoint tags in December 2026: the region suffix
// is gone ("azure/us" is now "azure", "amazon-bedrock/us-east-1" is now
// "amazon-bedrock"). The old names are kept after the new ones so a rename
// back, or a staggered rollout, does not block every model again.
/** Model -> its ZDR endpoints, in order of preference. US regions first. */
export const ZDR_PINS: Record<string, string[]> = {
  'openai/gpt-6.1-sol': ['azure', 'azure/us', 'openai'],
  'openai/gpt-6-sol': ['azure', 'azure/us', 'openai'],
  'openai/gpt-6-luna': ['azure', 'azure/us', 'openai'],
  'anthropic/claude-opus-5.5': ['amazon-bedrock', 'amazon-bedrock/us-east-1', 'google-vertex/global', 'google-vertex/us'],
  'anthropic/claude-sonnet-5.5': ['google-vertex/global', 'google-vertex/us', 'amazon-bedrock'],
  'anthropic/claude-sonnet-5': ['amazon-bedrock', 'amazon-bedrock/us-east-1', 'google-vertex/global', 'google-vertex/us'],
  'google/gemini-3.8-flash': ['google-vertex/global'],
  'typesafe/jev-1.13': ['typesafe/zdr', 'typesafe'],
  'perplexity/pplx-decider-v1.1-27b': ['perplexity'],
  'inception/mercury-decide': ['inception'],
};

export interface ZdrStatus { checkedAt: number; ok: boolean; error?: string; models: Record<string, { pinned: string[]; live: string[] }> }

let status: ZdrStatus = { checkedAt: 0, ok: false, models: {} };
let live: Map<string, Set<string>> | null = null;

export function parseZdrList(data: unknown): Map<string, Set<string>> {
  const rows: any[] = Array.isArray((data as any)?.data) ? (data as any).data : Array.isArray(data) ? (data as any[]) : [];
  const m = new Map<string, Set<string>>();
  for (const r of rows) {
    const id = String(r?.model_id || ''), tag = String(r?.tag || '');
    if (!id || !tag) continue;
    if (!m.has(id)) m.set(id, new Set());
    m.get(id)!.add(tag);
  }
  return m;
}

export async function refreshZdr(fetcher: typeof fetch = fetch): Promise<ZdrStatus> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) { status = { checkedAt: Date.now(), ok: false, error: 'no OpenRouter key', models: {} }; return status; }
  try {
    const res = await fetcher('https://openrouter.ai/api/v1/endpoints/zdr', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`ZDR list ${res.status}`);
    live = parseZdrList(await res.json());
    const models: ZdrStatus['models'] = {};
    for (const [model, pinned] of Object.entries(ZDR_PINS)) models[model] = { pinned, live: pinned.filter((p) => live!.get(model)?.has(p)) };
    status = { checkedAt: Date.now(), ok: true, models };
  } catch (err: any) {
    // A failed check keeps the last good list for up to a day, then fails closed.
    status = { ...status, error: String(err?.message || err).slice(0, 200), ok: !!live && Date.now() - status.checkedAt < 24 * 3600_000 };
  }
  return status;
}

export const zdrStatus = () => status;

/**
 * The endpoints a model may use right now: its pins that are on the live ZDR
 * list. [] means blocked. Before the first successful check, the pins are used
 * (OpenRouter still enforces zdr: true on every request).
 */
export function zdrProviders(model: string): string[] {
  const pinned = ZDR_PINS[model];
  if (!pinned) return [];
  if (!live) return status.checkedAt && !status.ok ? [] : pinned;
  if (!status.ok) return [];
  return pinned.filter((p) => live!.get(model)?.has(p));
}

export function zdrRouting(model: string) {
  return { zdr: true, data_collection: 'deny', allow_fallbacks: false, only: zdrProviders(model) } as const;
}

let timer: NodeJS.Timeout | null = null;
export function startZdrWatch() {
  if (timer || !process.env.OPENROUTER_API_KEY) return;
  void refreshZdr().then((s) => {
    const blocked = Object.entries(s.models).filter(([, v]) => !v.live.length).map(([k]) => k);
    console.log(`[zdr] live list ${s.ok ? 'checked' : `unavailable (${s.error})`}${blocked.length ? `; blocked: ${blocked.join(', ')}` : ''}`);
  });
  timer = setInterval(() => { void refreshZdr(); }, 6 * 3600_000);
  timer.unref?.();
}
