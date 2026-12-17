// (server-only) Wrapper for Plivo's webhooks: off unless configured, signed or refused.
import { HANGUP_XML, REJECT_XML, phoneConfig, plivoRequest, xml } from './server';

export function plivoWebhook(fn: (params: Record<string, string>, id: string) => Promise<Response>, refuse: 'reject' | 'hangup' | 'empty' = 'reject') {
  return async (req: Request, ctx?: { params?: Promise<{ id?: string }> }) => {
    const refusal = (status: number) => (refuse === 'empty' ? new Response(null, { status }) : xml(refuse === 'reject' ? REJECT_XML : HANGUP_XML, status));
    if (!phoneConfig().enabled) return refusal(503);
    const params = await plivoRequest(req);
    if (!params) {
      console.log(`[phone] bad signature on ${new URL(req.url).pathname}`);
      return refusal(403);
    }
    const id = String((await ctx?.params)?.id || '');
    try {
      return await fn(params, id);
    } catch (err: any) {
      // Fail closed: never answer a call we could not check.
      console.error(`[phone] ${new URL(req.url).pathname} failed:`, err?.message || err);
      return refusal(200);
    }
  };
}
