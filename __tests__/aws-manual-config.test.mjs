import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

let directory, worker, consoleEnv;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'aws-manual-config-'));
  writeFileSync(join(directory, 'console.env'), 'test\n');
  writeFileSync(join(directory, 'docker'), `#!/usr/bin/env bash
case "$*" in
  *"config --quiet"*) exit 0 ;;
  *"../console.compose.yml"*) printf '%s' "$TEST_CONSOLE_JSON" ;;
  *) printf '%s' "$TEST_WORKER_JSON" ;;
esac
`, {mode:0o700});
  worker = {
    TYPE3_WORKER_KEY:'a'.repeat(32),TYPE3_PB_ADMIN_EMAIL:'admin@example.com',TYPE3_PB_ADMIN_PASSWORD:'fake-test-only',
    TYPE3_TF_STATE_BUCKET:'state-test',TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL:'worker@test.iam.gserviceaccount.com',
    TYPE3_LETSENCRYPT_EMAIL:'admin@example.com',TYPE3_GIT_REF:'test',
    TYPE3_AWS_AI_POOL:'projects/123456789/locations/global/workloadIdentityPools/ns-managed-aws',
    TYPE3_AWS_AI_EMAIL:'runtime@test.iam.gserviceaccount.com',TYPE3_SOURCE_BASE_ENV_SECRET:'projects/test/secrets/base/versions/latest',
    NS_MAIL_ROOT:'a'.repeat(64),NS_MAIL_DOMAIN:'console.example.com',
  };
  consoleEnv = {APP_URL:'https://console.example.com',TYPE3_AWS_AI_POOL:worker.TYPE3_AWS_AI_POOL,TYPE3_AWS_AI_EMAIL:worker.TYPE3_AWS_AI_EMAIL,
    TYPE3_AWS_GOOGLE_SUBJECT:'1'.repeat(21),SMTP_HOST:'',SMTP_SENDER_ADDRESS:'',SMTP_PORT:'587'};
});
afterEach(() => rmSync(directory,{force:true,recursive:true}));
const run = mode => spawnSync('bash',[resolve('deploy/nyayasetu/terraform-worker/check-config.sh'),join(directory,'console.env'),mode],{
  encoding:'utf8',env:{...process.env,PATH:directory+':'+process.env.PATH,
    TEST_WORKER_JSON:JSON.stringify({services:{'terraform-worker':{environment:worker}}}),
    TEST_CONSOLE_JSON:JSON.stringify({services:{app:{environment:consoleEnv}}})},
});
it('manual AWS readiness does not require SMTP; email readiness still does',()=>{
  const manual=run('--aws-manual');
  expect(manual.status).toBe(0);
  expect(manual.stdout).toContain('manual authorization inputs present');
  const email=run('--aws');
  expect(email.status).not.toBe(0);
  expect(email.stderr).toContain('SMTP_HOST');
  expect(email.stderr).toContain('SMTP_SENDER_ADDRESS');
  expect(email.stdout+email.stderr).not.toContain(worker.TYPE3_PB_ADMIN_PASSWORD);
});
it('allows customer mode with no managed AI configuration or subject override',()=>{
  for (const key of ['TYPE3_AWS_AI_POOL','TYPE3_AWS_AI_EMAIL','TYPE3_AWS_GOOGLE_SUBJECT','TYPE3_AWS_AI_ENV','TYPE3_SOURCE_BASE_ENV_SECRET','NS_MAIL_ROOT']) {
    delete worker[key]; delete consoleEnv[key];
  }
  expect(run('--aws-manual').status).toBe(0);
  consoleEnv.SMTP_HOST='smtp.example.com'; consoleEnv.SMTP_SENDER_ADDRESS='mail@example.com';
  expect(run('--aws').status).toBe(0);
});
it('rejects incomplete opt-in managed AI settings',()=>{
  delete worker.TYPE3_AWS_AI_EMAIL;
  const result=run('--aws-manual');
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('TYPE3_AWS_AI_EMAIL');
});

it('managed Google authentication needs the pool but not a managed text-model source',()=>{
  worker.TYPE3_AWS_AI_MODE=consoleEnv.TYPE3_AWS_AI_MODE='managed_google';
  delete worker.TYPE3_SOURCE_BASE_ENV_SECRET;
  expect(run('--aws-manual').status).toBe(0);
  delete worker.TYPE3_AWS_AI_POOL;
  expect(run('--aws-manual').stderr).toContain('TYPE3_AWS_AI_POOL');
});
