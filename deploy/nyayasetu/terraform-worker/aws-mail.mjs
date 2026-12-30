import { createHmac } from 'node:crypto';

export function mailSettings(id, env = process.env) {
  const root = env.NS_MAIL_ROOT;
  const host = env.NS_MAIL_DOMAIN;
  if (!/^[a-f0-9]{64}$/.test(root || '') || !/^[a-z0-9.-]+\.[a-z]{2,63}$/.test(host || '') ||
      !/^[a-z0-9]{15}$/.test(id || '')) throw new Error('invalid_aws_mail_config');
  const key = createHmac('sha256', root).update('aws-mail-v1:' + id).digest('hex');
  return 'NS_MAIL_URL=https://' + host + '/api/ns-aws-mail\nNS_MAIL_FIRM=' + id + '\nNS_MAIL_KEY=' + key + '\n';
}
