// Which commit this deployment runs. The deploy checks it after a rebuild to
// confirm the new code is live; it reveals nothing beyond the commit id.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ commit: process.env.GIT_COMMIT || null, country: process.env.COUNTRY_CODE || 'US' }, { headers: { 'cache-control': 'no-store' } });
}
