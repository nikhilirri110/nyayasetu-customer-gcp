// The provisioner accepts a job only with a fresh signature from the console.
import assert from 'node:assert/strict';
import { sign, verify } from './sign.mjs';

const key = 'k'.repeat(48);
const body = JSON.stringify({ cmd: 'status', args: [] });
const now = 1_800_000_000_000;
const ts = String(now);
assert.equal(verify(key, ts, body, sign(key, ts, body), now), true);
assert.equal(verify(key, ts, body, sign('x'.repeat(48), ts, body), now), false, 'wrong key');
assert.equal(verify(key, ts, body + ' ', sign(key, ts, body), now), false, 'changed body');
assert.equal(verify(key, ts, body, '', now), false, 'unsigned');
assert.equal(verify(key, ts, body, sign(key, ts, body), now + 5 * 60_000 + 1), false, 'older than five minutes');
assert.equal(verify(key, ts, body, sign(key, ts, body), now - 5 * 60_000 - 1), false, 'from the future');
console.log('sign ok');

// Which jobs the provisioner runs: firm arguments are plain subdomains, never paths.
const { allowed } = await import('./jobs.mjs');
assert.equal(allowed('backup', ['medhaslaw', 'manual']), true);
assert.equal(allowed('backup', ['all', 'nightly']), true);
assert.equal(allowed('provision', ['medhaslaw', '5ada291', 'abc123def456ghi']), true);
assert.equal(allowed('upgrade', ['medhaslaw']), true);
assert.equal(allowed('restore', ['medhaslaw', 's3://bkt/nyayasetu/medhaslaw/nightly/medhaslaw-20261108-013000-nightly.zip']), true);
assert.equal(allowed('destroy', ['medhaslaw', '--only-if', 'abc123def456ghi']), true);
assert.equal(allowed('status', ['--json']), true);
for (const [cmd, args] of [['destroy', ['../src']], ['destroy', ['/']], ['backup', ['../firms/x', 'manual']], ['restore', ['medhaslaw', 's3://bkt/../x']], ['upgrade', ['medhaslaw', '$(id)']], ['destroy-all', []], ['import-shared', ['x', 'y', 'z']], ['backup', ['medhaslaw', 'weekly']], ['destroy', ['medhaslaw']]]) {
  assert.equal(allowed(cmd, args), false, `${cmd} ${args.join(' ')}`);
}
console.log('jobs ok');
