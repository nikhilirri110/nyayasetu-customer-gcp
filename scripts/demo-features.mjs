// Turn every firm feature on in the local v5 PocketBase, for demos.
// Lisa voice (and so the phone line), knowledge graph, decision checks and the
// independent Council; single-region processing off so no model step is refused.
//   node scripts/demo-features.mjs
const PB = process.env.PB_URL || 'http://127.0.0.1:8091';
const email = process.env.PB_ADMIN_EMAIL || 'admin@councilgpt.local';
const password = process.env.PB_ADMIN_PASSWORD || 'councilgpt-local-admin';

async function call(path, init = {}, token) {
  const r = await fetch(PB + path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) } });
  if (!r.ok) throw new Error(`${init.method || 'GET'} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const { token } = await call('/api/collections/_superusers/auth-with-password', { method: 'POST', body: JSON.stringify({ identity: email, password }) });
const { items } = await call('/api/collections/firms/records?perPage=200', {}, token);

for (const f of items) {
  const settings = { ...(f.settings || {}) };
  const mp = settings.model_policy || {};
  // The OpenRouter checks only where the firm allows a second model provider
  // (real client firms are Claude only).
  const second = !Array.isArray(mp.allowed_models) || mp.allowed_models.some((m) => String(m).startsWith('openrouter:'));
  settings.model_policy = { ...mp, voice_agent: true, knowledge_graph: true, decision_checks: second, independent_council: second };
  settings.residency = { ...(settings.residency || {}), single_region: false };
  await call(`/api/collections/firms/records/${f.id}`, { method: 'PATCH', body: JSON.stringify({ settings }) }, token);
  const notes = [];
  if (f.status && f.status !== 'active') notes.push(`status ${f.status}`);
  if (Number(f.ai_budget_usd) > 0) notes.push(`AI budget $${f.ai_budget_usd}/month`);
  console.log(`${f.name}: all features on${notes.length ? ` (${notes.join(', ')})` : ''}`);
}
