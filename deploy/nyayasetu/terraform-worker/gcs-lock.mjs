import { applicationDefaultToken } from './gcp-auth.mjs';
import { type3StatePrefix } from './config.mjs';

export class GcsLockStore {
  constructor({ bucket, fetchImpl = fetch, tokenProvider, now = Date.now }) {
    this.bucket = bucket;
    this.fetch = fetchImpl;
    this.tokenProvider = tokenProvider || applicationDefaultToken;
    this.now = now;
  }

  async request(url, options = {}) {
    const token = await this.tokenProvider();
    const response = await this.fetch(url, {
      ...options,
      headers: { ...options.headers, authorization: `Bearer ${token}` },
    });
    return response;
  }

  objectUrl(firmId, query = '') {
    const objectName = encodeURIComponent(`${type3StatePrefix(firmId)}/worker.lock.json`);
    return `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${objectName}${query}`;
  }

  uploadUrl(firmId, generationMatch) {
    const name = `${type3StatePrefix(firmId)}/worker.lock.json`;
    const query = new URLSearchParams({ uploadType: 'media', name, ifGenerationMatch: String(generationMatch) });
    return `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?${query}`;
  }

  async read(firmId) {
    const metadataResponse = await this.request(this.objectUrl(firmId));
    if (metadataResponse.status === 404) return null;
    if (!metadataResponse.ok) throw new Error(`gcs_lock_read_${metadataResponse.status}`);
    const metadata = await metadataResponse.json();
    const contentResponse = await this.request(this.objectUrl(firmId, '?alt=media'));
    if (!contentResponse.ok) throw new Error(`gcs_lock_content_${contentResponse.status}`);
    return { generation: metadata.generation, lock: await contentResponse.json() };
  }

  async write(firmId, generationMatch, lock) {
    const response = await this.request(this.uploadUrl(firmId, generationMatch), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(lock),
    });
    if (response.status === 412 || response.status === 409) return null;
    if (!response.ok) throw new Error(`gcs_lock_write_${response.status}`);
    const metadata = await response.json();
    return metadata.generation;
  }

  async acquire(firmId, owner, leaseMs) {
    const now = this.now();
    const lock = { owner, expires_at: now + leaseMs };
    const created = await this.write(firmId, 0, lock);
    if (created) return this.handle(firmId, owner, created, leaseMs);

    const current = await this.read(firmId);
    const expiresAt = Number(current?.lock?.expires_at);
    if (!current || !Number.isFinite(expiresAt) || expiresAt > now) return null;
    const replaced = await this.write(firmId, current.generation, lock);
    return replaced ? this.handle(firmId, owner, replaced, leaseMs) : null;
  }

  handle(firmId, owner, initialGeneration, leaseMs) {
    let generation = initialGeneration;
    let released = false;
    return {
      renew: async () => {
        if (released) throw new Error('gcs_lock_released');
        const next = await this.write(firmId, generation, { owner, expires_at: this.now() + leaseMs });
        if (!next) throw new Error('gcs_lock_lost');
        generation = next;
      },
      release: async () => {
        if (released) return;
        const response = await this.request(this.objectUrl(firmId, `?generation=${encodeURIComponent(generation)}&ifGenerationMatch=${encodeURIComponent(generation)}`), {
          method: 'DELETE',
        });
        if (response.status !== 404 && response.status !== 412 && !response.ok) {
          throw new Error(`gcs_lock_release_${response.status}`);
        }
        released = true;
      },
    };
  }
}

