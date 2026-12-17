import { describe, expect, it } from 'vitest';
import {
  FirmSubdomainSchema,
  PocketBaseIdSchema,
  Type3GcpDeploymentSchema,
  Type3OnboardSchema,
  type3TerraformStatePrefix,
} from '@/lib/os/type3-deployment';

const valid = {
  provider: 'gcp',
  project_id: 'main-i59jif',
  region: 'asia-south1',
  zone: 'asia-south1-a',
  machine_type: 'e2-standard-8',
  boot_disk_gb: 100,
};

describe('Type 3 GCP deployment validation', () => {
  it('accepts the initial GCP development configuration', () => {
    expect(Type3GcpDeploymentSchema.parse(valid)).toEqual(valid);
  });

  it('rejects an unexpected project', () => {
    expect(Type3GcpDeploymentSchema.safeParse({ ...valid, project_id: 'other-project' }).success).toBe(false);
  });

  it('rejects an unexpected region', () => {
    expect(Type3GcpDeploymentSchema.safeParse({ ...valid, region: 'us-central1' }).success).toBe(false);
  });

  it('rejects an unexpected zone', () => {
    expect(Type3GcpDeploymentSchema.safeParse({ ...valid, zone: 'asia-south1-b' }).success).toBe(false);
  });

  it('rejects invalid machine types', () => {
    for (const machineType of ['', 'n2-standard-8', '../e2-standard-8', 'e2-standard-']) {
      expect(Type3GcpDeploymentSchema.safeParse({ ...valid, machine_type: machineType }).success, machineType).toBe(false);
    }
  });

  it('rejects disk sizes outside the backend bounds', () => {
    for (const boot_disk_gb of [49, 2001, 100.5, 0]) {
      expect(Type3GcpDeploymentSchema.safeParse({ ...valid, boot_disk_gb }).success, String(boot_disk_gb)).toBe(false);
    }
  });

  it('rejects invalid PocketBase firm IDs', () => {
    for (const firmId of ['', '../abc', 'ABC123456789012', 'a'.repeat(14), 'a'.repeat(16), 'a-bcdefghijklmn']) {
      expect(PocketBaseIdSchema.safeParse(firmId).success, firmId).toBe(false);
    }
  });

  it('accepts a valid PocketBase firm ID', () => {
    expect(PocketBaseIdSchema.parse('abc123def456ghi')).toBe('abc123def456ghi');
  });

  it('rejects invalid or reserved subdomains', () => {
    for (const subdomain of ['A', '-abc', 'ab-', 'x--y', 'www', 'admin', 'medha_law', 'a'.repeat(33)]) {
      expect(FirmSubdomainSchema.safeParse(subdomain).success, subdomain).toBe(false);
    }
  });

  it('normalizes valid subdomains and creates a deterministic GCS prefix', () => {
    expect(FirmSubdomainSchema.parse('Medha-Law')).toBe('medha-law');
    expect(type3TerraformStatePrefix('abc123def456ghi')).toBe('nyayasetu/type3/abc123def456ghi');
  });

  it('rejects unexpected onboarding fields, including secret-like fields', () => {
    const onboard = {
      firm_id: 'abc123def456ghi',
      subdomain: 'medha-law',
      cloud: valid,
    };
    for (const extra of [
      { access_token: 'secret' },
      { gcp_credentials: '{"private_key":"secret"}' },
      { base_env: 'OPENROUTER_API_KEY=secret' },
      { gcp_json: '{"private_key":"secret"}' },
    ]) {
      expect(Type3OnboardSchema.safeParse({ ...onboard, ...extra }).success).toBe(false);
    }
  });

  it('rejects unexpected fields inside cloud configuration', () => {
    expect(Type3GcpDeploymentSchema.safeParse({ ...valid, gcp_credentials: 'secret' }).success).toBe(false);
  });
});
