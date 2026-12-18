export class PocketBaseClient {
  constructor({ baseUrl, email, password, fetchImpl = fetch }) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.email = email;
    this.password = password;
    this.fetch = fetchImpl;
    this.token = '';
  }

  async authenticate() {
    const response = await this.fetch(`${this.baseUrl}/api/collections/_superusers/auth-with-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identity: this.email, password: this.password }),
    });
    if (!response.ok) throw new Error('pocketbase_auth_failed');
    const data = await response.json();
    if (typeof data.token !== 'string' || !data.token) throw new Error('pocketbase_auth_failed');
    this.token = data.token;
  }

  async request(path, options = {}, retry = true) {
    if (!this.token) await this.authenticate();
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: { ...options.headers, authorization: `Bearer ${this.token}` },
    });
    if (response.status === 401 && retry) {
      this.token = '';
      return this.request(path, options, false);
    }
    if (!response.ok) throw new Error(`pocketbase_http_${response.status}`);
    if (response.status === 204) return null;
    return response.json();
  }

  getJob(jobId) {
    return this.request(`/api/collections/ns_jobs/records/${encodeURIComponent(jobId)}`);
  }

  getFirm(firmId) {
    return this.request(`/api/collections/ns_firms/records/${encodeURIComponent(firmId)}`);
  }

  async updateJob(jobId, fields) {
    return this.request(`/api/collections/ns_jobs/records/${encodeURIComponent(jobId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    });
  }

  async updateFirm(firmId, fields) {
    return this.request(`/api/collections/ns_firms/records/${encodeURIComponent(firmId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    });
  }

  async assertCleanupReady(firmId, jobId) {
    const firm = await this.getFirm(firmId);
    if (firm.deployment_type !== 'type3' || firm.deployment_status !== 'destroying') throw new Error('firm_job_mismatch');
    for (const collection of ['ns_jobs', 'ns_events']) {
      const schema = await this.request('/api/collections/' + collection);
      const field = schema.fields?.find(f => f.name === 'firm');
      if (!field?.cascadeDelete || field.collectionId !== firm.collectionId ||
          (collection === 'ns_jobs' && !schema.indexes?.some(sql => sql.includes('idx_ns_one_live_job')))) {
        throw new Error('cleanup_schema_missing');
      }
    }
    const job = await this.getJob(jobId);
    if (job.firm !== firmId || job.kind !== 'type3_destroy' || job.status !== 'running') throw new Error('firm_job_mismatch');
  }

  async deleteFirm(firmId, signal) {
    return this.request('/api/collections/ns_firms/records/' + encodeURIComponent(firmId), { method: 'DELETE', signal });
  }

  async listRunnableJobs(page = 1) {
    const filter = '(status = "queued" || status = "leased" || status = "running")';
    const query = new URLSearchParams({ page: String(page), perPage: '100', filter, sort: 'created' });
    return this.request(`/api/collections/ns_jobs/records?${query}`);
  }
}
