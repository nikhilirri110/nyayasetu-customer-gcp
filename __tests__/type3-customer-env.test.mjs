import { describe, expect, it, vi } from 'vitest';
import { customerEnvDestination, decodeCustomerEnv, uploadCustomerEnv } from '../deploy/nyayasetu/terraform-worker/customer-env.mjs';

const config = { awsSourceProject: 'example-project' };
const data = Buffer.from('API_KEY=test\n# comment\nVOICE=true\n').toString('base64');

describe('customer environment upload', () => {
  it('derives secret names from validated customer identifiers', () => {
    expect(customerEnvDestination('aws', '123456789012', config)).toEqual({
      project: 'example-project', secret: 'ns-aws-123456789012-base-env',
    });
    expect(customerEnvDestination('gcp', 'example-project', config).secret).toBe('ns-customer-example-project-base-env');
    expect(() => customerEnvDestination('aws', '../other', config)).toThrow();
    expect(() => customerEnvDestination('gcp', 'main-i59jif', config)).toThrow();
  });
  it('rejects invalid or oversized files', () => {
    expect(() => decodeCustomerEnv('not base64')).toThrow();
    expect(() => decodeCustomerEnv(Buffer.from('plain text').toString('base64'))).toThrow();
    expect(() => decodeCustomerEnv(Buffer.alloc(65537, 65).toString('base64'))).toThrow();
  });
  it('uploads only to the derived secret and propagates conflicts', async () => {
    const secrets = { createWithVersion: vi.fn().mockResolvedValue(undefined) };
    expect(await uploadCustomerEnv({ cloud: 'aws', id: '123456789012', data }, config, secrets)).toEqual({ ok: true });
    expect(secrets.createWithVersion).toHaveBeenCalledWith('example-project', 'ns-aws-123456789012-base-env', expect.any(Buffer));
    secrets.createWithVersion.mockRejectedValueOnce(new Error('customer_secret_exists'));
    await expect(uploadCustomerEnv({ cloud: 'aws', id: '123456789012', data }, config, secrets)).rejects.toThrow('customer_secret_exists');
  });
});
