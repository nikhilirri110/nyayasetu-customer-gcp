import { impersonatingTokenProvider } from './gcp-auth.mjs';
import { validCustomerTarget } from './config.mjs';
import { decodeCustomerEnv } from './customer-env.mjs';

export async function uploadFirmEnv(payload, manager, access) {
  const {customer, cloud, id, replaceVersion} = payload;
  if (cloud !== 'gcp' || !customer?.runtimeServiceAccountEmail || !validCustomerTarget(customer)
      || id !== customer.projectId || customer.runtimeServiceAccountEmail === customer.serviceAccountEmail)
    throw Error('invalid_customer_target');
  const bytes = decodeCustomerEnv(payload.data);
  try {
    const report = await access.verify(customer);
    if (!report.ok || report.mode !== 'customer_managed') throw Error('invalid_customer_target');
    const scoped = manager.withTokenProvider(impersonatingTokenProvider(customer.serviceAccountEmail));
    const secret = customer.firmSlug+'-base-env';
    const latest = await scoped.latestVersion(id,secret);
    if (latest && !replaceVersion) return {ok:false, confirmVersion:latest.number};
    if (replaceVersion !== latest?.number) throw Error('customer_secret_exists');
    await scoped.addVersion(id,secret,bytes);
    return {ok:true};
  } finally { bytes.fill(0); }
}
