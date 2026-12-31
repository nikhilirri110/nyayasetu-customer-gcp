import { applicationDefaultToken } from './gcp-auth.mjs';

const SECRET_RESOURCE = /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/secrets\/[A-Za-z0-9_-]{1,255}\/versions\/latest$/;
const MAX_SECRET_BYTES = 64 * 1024;

export class GcpSecretManager {
  constructor({ fetchImpl = fetch, tokenProvider = applicationDefaultToken }) {
    this.fetch = fetchImpl;
    this.tokenProvider = tokenProvider;
  }

  withTokenProvider(tokenProvider) { return new GcpSecretManager({ fetchImpl: this.fetch, tokenProvider }); }

  async request(url, options = {}) {
    const token = await this.tokenProvider();
    const response = await this.fetch(url, {
      signal: AbortSignal.timeout(20000),
      ...options,
      headers: { ...options.headers, authorization: `Bearer ${token}` },
    });
    return response;
  }

  async readSource(resourceName) {
    if (!SECRET_RESOURCE.test(resourceName)) throw new Error('invalid_secret_source');
    const response = await this.request(`https://secretmanager.googleapis.com/v1/${resourceName}:access`);
    if (!response.ok) throw new Error(`secret_source_http_${response.status}`);
    const data = await response.json();
    if (typeof data?.payload?.data !== 'string') throw new Error('secret_source_unavailable');
    const payload = Buffer.from(data.payload.data, 'base64');
    if (payload.length === 0 || payload.length > MAX_SECRET_BYTES) throw new Error('secret_source_invalid_size');
    return payload;
  }

  async hasEnabledVersion(projectId, secretId, protectDisabled = false) {
    const version = await this.latestVersion(projectId, secretId, false);
    if (protectDisabled && version && !version.enabled) throw Error('secret_version_missing');
    return version?.enabled === true;
  }

  async latestVersion(projectId, secretId, requireNumber = true) {
    const name = `projects/${encodeURIComponent(projectId)}/secrets/${encodeURIComponent(secretId)}/versions/latest`;
    const response = await this.request(`https://secretmanager.googleapis.com/v1/${name}`);
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`secret_version_http_${response.status}`);
    const version = await response.json();
    const number = version.name?.split('/').pop();
    if (requireNumber && !/^[0-9]+$/.test(number || '')) throw Error('invalid_secret_version');
    return { number, enabled: version.state === 'ENABLED' };
  }

  async addVersion(projectId, secretId, payload) {
    if (!Buffer.isBuffer(payload) || payload.length === 0 || payload.length > MAX_SECRET_BYTES) {
      throw new Error('secret_source_invalid_size');
    }
    const name = `projects/${encodeURIComponent(projectId)}/secrets/${encodeURIComponent(secretId)}`;
    const response = await this.request(`https://secretmanager.googleapis.com/v1/${name}:addVersion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ payload: { data: payload.toString('base64') } }),
    });
    if (!response.ok) throw new Error(`secret_upload_http_${response.status}`);
  }

  async createWithVersion(projectId, secretId, payload) {
    const name = `projects/${encodeURIComponent(projectId)}`;
    const response = await this.request(`https://secretmanager.googleapis.com/v1/${name}/secrets?secretId=${encodeURIComponent(secretId)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ replication: { automatic: {} } }),
    });
    if (response.status === 409) throw new Error('customer_secret_exists');
    if (!response.ok) throw new Error('customer_secret_create_failed');
    await this.addVersion(projectId, secretId, payload);
  }
}
