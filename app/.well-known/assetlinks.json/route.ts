// Android app links for the Nyaya Setu phone app: https://<site>/m/* opens
// the app. ANDROID_CERT_SHA256 is a comma list of signing-certificate
// fingerprints (upload key and Play app-signing key); 404 until it is set.
export const dynamic = 'force-dynamic';

export function GET() {
  const prints = (process.env.ANDROID_CERT_SHA256 || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!prints.length) return new Response('Not found', { status: 404 });
  const body = [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'com.councilgpt.app', sha256_cert_fingerprints: prints },
  }];
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=300' } });
}
