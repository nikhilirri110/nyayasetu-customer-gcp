'use client';
// Browser client for /api/console/*: same tokens as the super admin area.
import { pb } from '@/lib/os/pb';
import { NeedsCode, platformSession, setPlatformSession } from '@/components/os/platform/api';

export { NeedsCode };

export async function consoleApi<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${pb().authStore.token}`);
  const s = platformSession();
  if (s) headers.set('x-platform-session', s);
  let body = init.body;
  if (init.json !== undefined) { headers.set('Content-Type', 'application/json'); body = JSON.stringify(init.json); }
  const res = await fetch(`/api/console${path}`, { ...init, method: init.method || (init.json !== undefined ? 'POST' : 'GET'), headers, body });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (res.status === 428) { setPlatformSession(''); throw new NeedsCode(data?.error || 'Enter your code'); }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
  return data as T;
}

export interface License { seats: number; expires_on: string; budget_inr: number; inr_per_usd: number; features: { voice: boolean; causelists: boolean } }
export interface NsFirm {
  id: string; sub: string; name: string; server: string; status: 'provisioning' | 'active' | 'failed' | 'suspended' | 'destroyed';
  version: string; previous_version: string; auto_upgrade: boolean; license: License; admin_name: string; admin_email: string;
  usage: any; usage_at: string; last_backup: string; last_error: string; created: string;
  deployment_type?: 'type2' | 'type3'; deployment_status?: string;
  cloud_provider?: 'aws' | 'gcp'; aws_machine_type?: string; aws_region?: string;
  aws_account_id?: string; aws_vpc_id?: string; aws_subnet_id?: string;
  gcp_project_id?: string; gcp_region?: string; gcp_zone?: string; gcp_machine_type?: string; boot_disk_gb?: number;
  instance_name?: string; external_ip?: string; firm_url?: string; terraform_state_prefix?: string;
}
export interface Type3Job { id: string; kind: string; status: string; phase: string; stage?: string; attempt: number; max_attempts: number; last_error: string; updated: string }
export const isType3 = (f: Pick<NsFirm, 'deployment_type'>) => f.deployment_type === 'type3';
export const DOMAIN_ROOT = process.env.NEXT_PUBLIC_NS_DOMAIN_ROOT || 'nyayasetu.councilgpt.com';
export const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n || 0);
