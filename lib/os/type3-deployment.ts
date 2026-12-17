import { z } from 'zod';

export const TYPE3_PROJECT_ID = 'main-i59jif';
export const TYPE3_REGION = 'asia-south1';
export const TYPE3_ZONE = 'asia-south1-a';

export const PocketBaseIdSchema = z.string()
  .regex(/^[a-z0-9]{15}$/, 'firm_id must be a 15-character lowercase PocketBase record ID');

export const FirmSubdomainSchema = z.string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/, 'subdomain must be 3 to 32 lowercase letters, digits or dashes')
  .refine((value) => !value.includes('--'), 'subdomain cannot contain double dashes')
  .refine((value) => !['www', 'console', 'admin', 'api', 'app', 'pb', 'voice', 'traefik', 'mail', 'smtp', 'status', 'nyayasetu', 'static', 'assets', 'cdn', 'auth', 'login', 'platform', 'help', 'support', 'ns'].includes(value), 'subdomain is reserved');

export const GcpMachineTypeSchema = z.string()
  .trim()
  .regex(/^e2-(?:standard|highmem|highcpu)-([2-9]|[1-9][0-9])$/, 'machine_type must be a supported e2 machine type');

export const Type3GcpDeploymentSchema = z.object({
  provider: z.literal('gcp'),
  project_id: z.literal(TYPE3_PROJECT_ID),
  region: z.literal(TYPE3_REGION),
  zone: z.literal(TYPE3_ZONE),
  machine_type: GcpMachineTypeSchema,
  boot_disk_gb: z.number().int().min(50).max(2000),
}).strict();

export const Type3OnboardSchema = z.object({
  firm_id: PocketBaseIdSchema,
  subdomain: FirmSubdomainSchema,
  cloud: Type3GcpDeploymentSchema,
}).strict();

export type Type3GcpDeployment = z.infer<typeof Type3GcpDeploymentSchema>;
export type Type3Onboard = z.infer<typeof Type3OnboardSchema>;

export function type3TerraformStatePrefix(firmId: string): string {
  const parsed = PocketBaseIdSchema.parse(firmId);
  return `nyayasetu/type3/${parsed}`;
}
