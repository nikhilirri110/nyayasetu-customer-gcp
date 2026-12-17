import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790003200_nyayasetu_type3.js'), 'utf8');

class Field {
  constructor(public data: any) { Object.assign(this, data); }
}

class Fields {
  list: any[];
  constructor(list: any[] = []) { this.list = list.map((f) => ({ ...f })); }
  getByName(name: string) { return this.list.find((f) => f.name === name); }
  add(field: any) { this.list.push(field); }
  removeByName(name: string) { this.list = this.list.filter((f) => f.name !== name); }
}

class Collection {
  name: string;
  fields: Fields;
  indexes: string[];
  listRule: any;
  records: any[];
  constructor(data: any) {
    this.name = data.name;
    this.fields = new Fields(data.fields || []);
    this.indexes = data.indexes || [];
    this.listRule = data.listRule;
    this.records = [];
  }
}

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', 'Collection', 'Field', src)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
  return { up, down };
}

function fakeApp() {
  const collections: Record<string, Collection> = {
    ns_firms: new Collection({
      name: 'ns_firms',
      fields: [
        { name: 'sub', type: 'text', required: true },
        { name: 'name', type: 'text', required: true },
        { name: 'server', type: 'text' },
        { name: 'status', type: 'select', values: ['provisioning', 'active', 'failed', 'suspended', 'destroyed'] },
        { name: 'license', type: 'json' },
      ],
    }),
  };
  const sql: string[] = [];
  let failQuery: string | null = null;
  let failDelete: string | null = null;
  let failSaveCollection: string | null = null;
  let jobCount = 0;
  let type3Count = 0;
  const recordFilterCalls: { collection: string; filter: string; limit: number; offset: number }[] = [];
  return {
    collections,
    sql,
    recordFilterCalls,
    setFailQuery(query: string) { failQuery = query; },
    setFailDelete(name: string) { failDelete = name; },
    setFailSaveCollection(name: string) { failSaveCollection = name; },
    setJobCount(count: number) { jobCount = count; },
    setType3Count(count: number) { type3Count = count; },
    findRecordsByFilter(collection: string, filter: string, sort: string, limit: number, offset: number) {
      recordFilterCalls.push({ collection, filter, limit, offset });
      if (collection === 'ns_jobs') {
        return Array.from({ length: jobCount }, (_, i) => ({ id: `job${i}` }));
      }
      if (collection === 'ns_firms' && filter.includes("deployment_type = 'type3'")) {
        return Array.from({ length: type3Count }, (_, i) => ({ id: `firm${i}` }));
      }
      return [];
    },
    findCollectionByNameOrId(name: string) {
      if (!collections[name]) throw new Error(`missing ${name}`);
      return collections[name];
    },
    save(collection: Collection) {
      if (failSaveCollection === collection.name) throw new Error(`save failed: ${collection.name}`);
      collections[collection.name] = collection;
    },
    delete(collection: Collection) {
      if (failDelete === collection.name) throw new Error(`delete failed: ${collection.name}`);
      delete collections[collection.name];
    },
    db: () => ({
      newQuery: (query: string) => ({
        execute: () => {
          sql.push(query);
          if (failQuery && query.includes(failQuery)) throw new Error(`database update failed: ${failQuery}`);
        },
      }),
    }),
  };
}

const names = (collection: Collection) => collection.fields.list.map((field: any) => field.name);

describe('1790003200_nyayasetu_type3 migration', () => {
  it('adds deployment metadata and persistent jobs without changing existing Type 2 fields', () => {
    const app = fakeApp();
    load().up(app);

    const firms = app.collections.ns_firms;
    expect(names(firms)).toEqual(expect.arrayContaining([
      'sub', 'name', 'server', 'status', 'license',
      'deployment_type', 'cloud_provider', 'gcp_project_id', 'gcp_region',
      'gcp_zone', 'gcp_machine_type', 'boot_disk_gb', 'instance_name',
      'external_ip', 'firm_url', 'terraform_state_prefix', 'deployment_status',
      'terraform_job_id', 'startup_status', 'started_at', 'provisioned_at', 'destroyed_at',
    ]));
    expect(firms.fields.getByName('deployment_type').values).toEqual(['type2', 'type3']);
    expect(firms.fields.getByName('cloud_provider').values).toEqual(['none', 'gcp']);
    expect(app.collections.ns_jobs).toBeDefined();
    expect(names(app.collections.ns_jobs)).toEqual(expect.arrayContaining([
      'firm', 'kind', 'status', 'phase', 'lease_owner', 'lease_expires',
      'heartbeat', 'attempt', 'max_attempts', 'firm_id', 'firm_slug',
      'terraform_state_prefix', 'last_error', 'started_at', 'finished_at',
      'by', 'detail',
    ]));
    expect(app.collections.ns_jobs.fields.getByName('status').values).toEqual([
      'queued', 'leased', 'running', 'succeeded', 'failed', 'cancelled',
    ]);
    expect(app.collections.ns_jobs.fields.getByName('firm').cascadeDelete).toBe(false);
  });

  it('is idempotent and preserves existing Type 2 records', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    const once = JSON.stringify(app.collections);
    up(app);
    expect(JSON.stringify(app.collections)).toBe(once);
    expect(app.sql.join('\n')).toContain("deployment_type = 'type2'");
    expect(app.sql.join('\n')).toContain("cloud_provider = 'none'");
    expect(app.sql.join('\n')).toContain("deployment_status = 'not_applicable'");
    down(app);
  });

  it('removes only Type 3 metadata and ns_jobs on down migration', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    down(app);
    expect(app.collections.ns_jobs).toBeUndefined();
    expect(names(app.collections.ns_firms)).toEqual(['sub', 'name', 'server', 'status', 'license']);
  });

  it('fails the migration clearly when a required firm default update fails', () => {
    const app = fakeApp();
    app.setFailQuery("UPDATE ns_firms SET cloud_provider = 'none'");
    expect(() => load().up(app)).toThrow(/database update failed.*cloud_provider/);
  });

  it('uses an optional non-cascading firm relation', () => {
    const app = fakeApp();
    load().up(app);
    const relation = app.collections.ns_jobs.fields.getByName('firm');
    expect(relation.cascadeDelete).toBe(false);
    expect(relation.required).toBe(false);
  });

  it('uses unlimited PocketBase record scans in both rollback guards', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    app.setJobCount(2);
    app.setType3Count(1);

    expect(() => down(app)).toThrow(/Refusing Type 3 rollback/);
    expect(app.recordFilterCalls).toEqual(
      expect.arrayContaining([
        { collection: 'ns_jobs', filter: '', limit: 0, offset: 0 },
        { collection: 'ns_firms', filter: "deployment_type = 'type3'", limit: 0, offset: 0 },
      ]),
    );
  });

  it('fails down migration clearly when removing fields fails', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    app.setFailSaveCollection('ns_firms');
    expect(() => down(app)).toThrow(/save failed: ns_firms/);
  });

  it('fails down migration clearly when deleting ns_jobs fails', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    app.setFailDelete('ns_jobs');
    expect(() => down(app)).toThrow(/delete failed: ns_jobs/);
  });

  it('blocks rollback when any job history exists', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    app.setJobCount(2);
    expect(() => down(app)).toThrow(/Refusing Type 3 rollback/);
    expect(app.collections.ns_jobs).toBeDefined();
  });

  it('blocks rollback when any Type 3 deployment exists', () => {
    const app = fakeApp();
    const { up, down } = load();
    up(app);
    app.setType3Count(1);
    expect(() => down(app)).toThrow(/Refusing Type 3 rollback/);
    expect(names(app.collections.ns_firms)).toContain('deployment_type');
  });
});
