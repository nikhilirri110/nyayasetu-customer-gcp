import { preflight } from '@/app/api/oauth/_lib/oauth';
import { authServerMetadata } from '@/app/api/oauth/_lib/metadata';

export const GET = authServerMetadata;
export const OPTIONS = preflight;
