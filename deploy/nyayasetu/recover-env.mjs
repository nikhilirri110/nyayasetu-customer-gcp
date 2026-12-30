// Local operator command only. Never send Docker inspect output to logs or the console.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const [home, sub, record] = process.argv.slice(2);
function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
function recover() {
  requireValue(/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(sub) && !sub.includes('--') &&
    /^[a-z0-9]{15}$/.test(record), 'Invalid subdomain or console record ID');
  requireValue(!['.gcp-adc', '.aws-customer', '.aws-wif'].some(m => existsSync(join(home, m))),
    'Only shared servers support this command');
  const dir = join(home, 'firms', sub);
  const file = join(dir, '.env');
  requireValue(lstatSync(dir).isDirectory(), 'Expected an existing firm directory');
  function checkEmpty() {
    const stat = lstatSync(file);
    requireValue(stat.isFile() && stat.size === 0, 'Only an empty regular .env can be restored');
  }
  checkEmpty();
  let app;
  try {
    [app] = JSON.parse(execFileSync('docker', ['inspect', '--type', 'container', 'ns-' + sub + '-app'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { throw new Error('Cannot inspect the firm app'); }
  const labels = app.Config.Labels;
  requireValue(app.State.Running && labels['com.docker.compose.project'] === 'ns-' + sub &&
    labels['com.docker.compose.service'] === 'app', 'Expected the running app for this firm');
  const env = new Map(app.Config.Env.map(line => {
    const split = line.indexOf('=');
    return [line.slice(0, split), line.slice(split + 1)];
  }));
  const domain = env.get('APP_URL')?.slice(8);
  requireValue(env.get('NS_ROLE') === 'instance' && env.get('APP_URL') === 'https://' + domain &&
    domain.startsWith(sub + '.') && /^[a-z0-9.-]+$/.test(domain), 'Unexpected app identity');
  const values = {
    SUB: sub, DOMAIN: domain, NS_HOME: home, NS_VERSION: env.get('GIT_COMMIT'),
    PB_ADMIN_EMAIL: env.get('OS_PB_ADMIN_EMAIL'), PB_ADMIN_PASSWORD: env.get('OS_PB_ADMIN_PASSWORD'),
    ENGINE_KEY: env.get('ENGINE_KEY'), VOICE_SECRET: env.get('VOICE_SECRET'),
    PLATFORM_SECRET: env.get('PLATFORM_SECRET'), CONNECTOR_ENC_KEY: env.get('CONNECTOR_ENC_KEY'),
    NS_CONSOLE_KEY: env.get('NS_CONSOLE_KEY'), NS_FIRM_ID: record,
  };
  const body = Object.entries(values).map(([key, value]) => {
    requireValue(value && /^[a-zA-Z0-9_@./+=-]+$/.test(value), 'Missing or unsupported ' + key);
    return key + '=' + value + '\n';
  }).join('');
  const tmp = file + '.recover-' + randomUUID();
  try {
    writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' });
    checkEmpty();
    renameSync(tmp, file);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
  console.log('Restored core firm settings for ' + sub + ' without restarting containers.');
}
try { recover(); } catch (error) {
  console.error('Recovery failed:', error.message);
  process.exitCode = 1;
}
