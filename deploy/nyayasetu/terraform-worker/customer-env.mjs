import { customerSource } from './preflight.mjs';
import { awsSourceName } from './aws-access.mjs';
import { uploadDirectAwsEnv } from './aws-customer-env.mjs';

export function customerEnvDestination(cloud, id, config) {
  const resource = cloud === 'gcp' ? customerSource(id)
    : cloud === 'aws' ? awsSourceName(config.awsSourceProject, id, 'base-env') : '';
  const match = /^projects\/([a-z][a-z0-9-]{4,28}[a-z0-9])\/secrets\/([A-Za-z0-9_-]+)\/versions\/latest$/.exec(resource);
  if (!match) throw new Error('invalid_customer_target');
  return { project: match[1], secret: match[2] };
}

export function decodeCustomerEnv(value) {
  if (typeof value !== 'string' || value.length > 87384 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new Error('invalid_env_file');
  const bytes = Buffer.from(value, 'base64');
  const text = bytes.toString('utf8');
  if (!bytes.length || bytes.length > 65536 || text.includes('\0') || !/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=/m.test(text)) {
    bytes.fill(0);
    throw new Error('invalid_env_file');
  }
  return bytes;
}

export async function uploadCustomerEnv(payload, config, secrets) {
  if (payload?.approval !== undefined || payload?.target !== undefined) {
    if (payload.cloud !== 'aws') throw new Error('invalid_customer_target');
    const bytes = decodeCustomerEnv(payload.data);
    try { return await uploadDirectAwsEnv(payload, bytes, config, secrets); }
    finally { bytes.fill(0); }
  }
  const { project, secret } = customerEnvDestination(payload?.cloud, payload?.id, config);
  const bytes = decodeCustomerEnv(payload?.data);
  try {
    // Creating only prevents an upload from overwriting an existing customer's configuration.
    await secrets.createWithVersion(project, secret, bytes);
    return { ok: true };
  } finally { bytes.fill(0); }
}
