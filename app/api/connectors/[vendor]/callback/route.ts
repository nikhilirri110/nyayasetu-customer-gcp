// GET /api/connectors/{google,microsoft}/callback: the vendor's consent popup
// lands here (the callback addresses registered for the v4 connectors). A
// top-level navigation, so there is no Authorization header: the signed state
// says which lawyer asked and for what. Stores the sealed tokens, records the
// connection in the audit trail, tells Settings and closes the popup.
import { adminPb, audit } from '@/lib/os/server';
import { accountEmail, exchangeCode, popupPage, vendorConfigured, verifyState } from '@/lib/os/connectors/oauth';
import { saveConnection } from '@/lib/os/connectors/store';
import type { UserRecord } from '@/lib/os/types';

const ENGINE_URL = process.env.ENGINE_URL || 'http://127.0.0.1:8787';

export async function GET(req: Request, ctx: { params: Promise<{ vendor: string }> }) {
  const { vendor } = await ctx.params;
  if (vendor !== 'google' && vendor !== 'microsoft') return new Response('Not found', { status: 404 });
  const url = new URL(req.url);
  const err = url.searchParams.get('error');
  if (err) return popupPage(false, err === 'access_denied' || err === 'consent_required' ? 'Permission was not granted. Nothing was connected.' : 'The connection was cancelled. Nothing was connected.');
  const code = url.searchParams.get('code');
  const claims = verifyState(url.searchParams.get('state') || '');
  if (!code || !claims || claims.vendor !== vendor) return popupPage(false, 'This connection link expired. Close this window and try again from Settings.');
  if (!vendorConfigured(vendor)) return popupPage(false, 'Connections are not set up on this site.');
  try {
    const pb = await adminPb();
    const user = await pb.collection('users').getOne<UserRecord & { disabled?: boolean }>(claims.uid).catch(() => null);
    if (!user || user.firm !== claims.firm || user.disabled) return popupPage(false, 'Your Nyaya Setu account could not be confirmed. Nothing was connected.');
    const tokens = await exchangeCode(claims, code);
    // Google can grant fewer scopes than asked when the lawyer unticks a box.
    const granted = tokens.scope.toLowerCase();
    if (vendor === 'google') {
      if (claims.features.includes('mail') && !granted.includes('gmail.readonly')) claims.features = claims.features.filter((f) => f !== 'mail');
      if (!granted.includes('calendar')) claims.features = claims.features.filter((f) => f !== 'calendar' && f !== 'calendar_write');
      if (!granted.includes('drive.file')) claims.features = claims.features.filter((f) => f !== 'drive');
      if (!claims.features.length) return popupPage(false, 'No mail or calendar permission was granted. Nothing was connected.');
    }
    const email = await accountEmail(vendor, tokens.access_token);
    const rec = await saveConnection(claims, tokens, email);
    await pb.collection('connector_events').create({ firm: claims.firm, user: claims.uid, connector: rec.id, kind: 'connected', ok: true, detail: { features: claims.features } }).catch(() => {});
    await audit({ firm: claims.firm, actor: user, type: 'connector.connected', summary: `${user.name} connected ${vendor === 'google' ? 'Google' : 'Microsoft'} (${claims.features.join(', ')})`, resourceType: 'connector', resourceId: rec.id, detail: { vendor, features: claims.features } });
    void fetch(`${ENGINE_URL}/kick`, { method: 'POST' }).catch(() => {});
    return popupPage(true, `Connected${email ? ` ${email}` : ''}. You can close this window.`);
  } catch (e: any) {
    console.error('[connectors] callback failed:', String(e?.message || e).slice(0, 300));
    return popupPage(false, String(e?.message || 'Could not finish connecting.').slice(0, 200));
  }
}
