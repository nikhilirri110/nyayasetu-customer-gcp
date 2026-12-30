import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awsProgress } from '../terraform-worker/aws-progress.mjs';
import { waitForApplicationHealth } from '../terraform-worker/terraform.mjs';

const url = 'https://firm.example.test';
const stages = ['proxy','checkout','build','image_app','image_engine','image_voice',
  'image_pocketbase','image_provisioner','provision','containers'];
const ping = stage => new Response(null, { headers: { 'X-Ns-Stage': stage } });

test('AWS builds are visible before the app answers and cannot bypass readiness', async () => {
  const seen = [];
  let i = 0;
  const opts = awsProgress(url, undefined, (phase, stage) => {
    assert.equal(phase, 'readiness');
    seen.push(stage);
  }, true, async (endpoint, init) => {
    assert.equal(endpoint, url + '/ping');
    assert.equal(init.redirect, 'error');
    return ping(stages[i] || 'finished');
  });
  await waitForApplicationHealth(url, undefined, {
    ...opts, intervalMs: 1, timeoutMs: 2000,
    fetchImpl: async endpoint => {
      if (endpoint.endsWith('/voice/healthz')) return Response.json({ credentials: 'ok' });
      const stage = [...stages, 'admin','ai_check','voice_check','finished'][i++];
      if (i <= stages.length) return new Response(null, { status: 502 });
      return Response.json({ awsStage: stage });
    },
  });
  assert.deepEqual(seen, [...stages,'admin','ai_check','voice_check','finished']);
});

test('unknown, duplicate, stale and terminal proxy hints never control health', async () => {
  const seen = [];
  let stage;
  const opts = awsProgress(url, undefined, (_, value) => seen.push(value), true, async () => ping(stage));
  for (stage of ['image_engine','image_engine','arbitrary log','image_app','failed','finished']) await opts.progress();
  assert.deepEqual(seen, ['image_engine']);
  await assert.rejects(opts.awsStage('failed'), /aws_startup_failed/);
  await assert.rejects(opts.awsStage('ai_failed'), /aws_ai_failed/);
  assert.equal(await opts.awsStage('containers'), false);
});

test('old AWS proxies without progress still allow independent health checks', async () => {
  const opts = awsProgress(url, undefined, assert.fail, false, async () => { throw Error('old VM'); });
  await waitForApplicationHealth(url, undefined, {
    ...opts, requireVoice: false, fetchImpl: async () => new Response(null, { status: 200 }),
  });
});
