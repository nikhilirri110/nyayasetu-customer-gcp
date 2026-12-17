/**
 * End-to-end check that the AGENT actually reaches for the connector tools.
 *
 * scripts/smoke-connectors.mts proves the tools work when called directly. This
 * proves the other half: that they are registered, allowlisted, and described
 * well enough that the model chooses them unprompted for a question about the
 * user's own mail and calendar — the failure mode where everything is wired
 * correctly and the agent still answers "I don't have access to your email".
 *
 * Read-only by design: the prompt asks it to look things up, never to send.
 *
 * Usage: npx tsx --env-file=.env scripts/test-agent-connectors.mts [--user <pbUserId>]
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAgent } from '../src/agent.js';
import { getAdmin } from '../src/pocketbase.js';
import { listConnectedProviders } from '../src/lib/connector-tokens.js';

const args = process.argv.slice(2);
const explicitUser = args.includes('--user') ? args[args.indexOf('--user') + 1] : undefined;

const PROMPT =
  'Two things about my own accounts: (1) what are the 3 most recent emails in my inbox — ' +
  'give me sender and subject for each; (2) what is on my calendar over the next 60 days? ' +
  'Look both up directly. Keep the answer short.';

async function main() {
  const admin = await getAdmin();
  if (!admin) throw new Error('No PocketBase superuser client — set POCKETBASE_ADMIN_EMAIL/PASSWORD.');

  let userId = explicitUser;
  if (!userId) {
    const rows = await admin.collection('connectors').getFullList<any>({ fields: 'user' });
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.user, (counts.get(r.user) ?? 0) + 1);
    userId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  if (!userId) throw new Error('No connector rows to test against.');

  const connected = await listConnectedProviders(userId);
  console.log(`User ${userId} — connected: ${connected.map((c) => c.provider).join(', ') || '(none)'}\n`);

  const cwd = await mkdtemp(join(tmpdir(), 'lisa-connector-e2e-'));
  const toolCalls: string[] = [];

  console.log('Running the agent…\n');
  const result = await runAgent({
    prompt: PROMPT,
    cwd,
    toolsContext: { pb: admin as any, userId, cwd },
    caseSelected: false,
    onEvent: (e) => {
      if (e.kind === 'tool_start') {
        toolCalls.push(e.name);
        console.log(`  → ${e.name} ${JSON.stringify(e.input).slice(0, 140)}`);
      }
    },
  });

  const connectorCalls = toolCalls.filter((n) =>
    /^(gmail_|calendar_|outlook_|drive_|sheets_|create_meet_space)/.test(n),
  );

  console.log('\n--- final answer ---');
  console.log(result.finalText);
  console.log('--- end ---\n');

  console.log(`Tool calls: ${toolCalls.join(', ') || '(none)'}`);
  console.log(`Connector tool calls: ${connectorCalls.join(', ') || '(none)'}`);
  if (result.error) console.log(`Run error: ${result.error}`);

  if (!connectorCalls.length) {
    console.log('\nFAIL — the agent never called a connector tool.');
    process.exit(1);
  }
  console.log('\nPASS — the agent used its connectors unprompted.');
}

main().catch((err) => {
  console.error('e2e failed:', err);
  process.exit(1);
});
