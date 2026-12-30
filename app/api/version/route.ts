import { readFileSync } from 'node:fs';

// Expose only a fixed stage label, never startup logs or credentials.
function awsStage() {
  if (!process.env.NS_AWS_STAGE_FILE) return undefined;
  try {
    const stage = readFileSync(process.env.NS_AWS_STAGE_FILE, 'utf8').trim();
    if (['provision','containers','admin','ai_check','ai_failed','voice_check','finished','failed'].includes(stage)) return stage;
  } catch { /* Status file not yet mounted. */ }
  return 'starting';
}
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ awsStage: awsStage(), commit: process.env.GIT_COMMIT || null, country: process.env.COUNTRY_CODE || 'US' }, { headers: { 'cache-control': 'no-store' } });
}
