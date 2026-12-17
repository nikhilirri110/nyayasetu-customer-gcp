import type PocketBase from 'pocketbase';
import {
  CAPABILITIES_GLOBAL_ID,
  disabledCapabilityMessage,
  sanitizeCapabilities,
  type CapabilityId,
} from '@/lib/capabilities/capabilities';
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';

function extractData(record: unknown): unknown {
  if (!record || typeof record !== 'object') return undefined;
  const rec = record as Record<string, unknown>;
  return rec.data ?? rec.capabilities ?? rec.value;
}

export class CapabilityDisabledError extends Error {
  readonly code = 'capability_disabled' as const;
  readonly capability: CapabilityId;

  constructor(capability: CapabilityId) {
    super(disabledCapabilityMessage(capability));
    this.name = 'CapabilityDisabledError';
    this.capability = capability;
  }
}

export async function loadCapabilities(pb: Pick<PocketBase, 'collection'>) {
  try {
    const record = await pb.collection('global').getOne(CAPABILITIES_GLOBAL_ID);
    return sanitizeCapabilities(extractData(record));
  } catch {
    const admin = await getPocketBaseAdmin();
    if (admin) {
      try {
        const record = await admin.collection('global').getOne(CAPABILITIES_GLOBAL_ID);
        return sanitizeCapabilities(extractData(record));
      } catch {
        return sanitizeCapabilities(undefined);
      }
    }
    return sanitizeCapabilities(undefined);
  }
}

export async function assertCapabilityEnabled(
  pb: Pick<PocketBase, 'collection'>,
  capability: CapabilityId,
): Promise<void> {
  const capabilities = await loadCapabilities(pb);
  if (capabilities[capability] === false) throw new CapabilityDisabledError(capability);
}

export function capabilityErrorBody(error: unknown) {
  if (error instanceof CapabilityDisabledError) {
    return { error: error.message, code: error.code, capability: error.capability };
  }
  return null;
}
