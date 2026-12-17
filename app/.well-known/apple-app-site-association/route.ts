// iOS universal links for the Nyaya Setu phone app: https://<site>/m/* opens
// the app. Served per site; 404 until IOS_TEAM_ID (the Apple developer team) is set.
export const dynamic = 'force-dynamic';

export function GET() {
  const team = (process.env.IOS_TEAM_ID || '').trim();
  if (!/^[A-Z0-9]{10}$/.test(team)) return new Response('Not found', { status: 404 });
  const body = { applinks: { details: [{ appIDs: [`${team}.com.councilgpt.app`], components: [
    // The hosted Drive picker is a web page the app shows itself; never hand it to the app. Excludes come first.
    { '/': '/m/drive-picker*', exclude: true },
    { '/': '/m/*' },
  ] }] } };
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=300' } });
}
