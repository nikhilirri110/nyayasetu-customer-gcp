// Keep the console, approval and deployment schemas on the same EC2 allowlist.
export const EC2_TYPES = ['m7i-flex.large', 'm6i.xlarge', 'm6i.2xlarge', 'r6i.xlarge'] as const;
const capacity: Record<typeof EC2_TYPES[number], string> = {
  'm7i-flex.large': '2 vCPU, 8 GiB',
  'm6i.xlarge': '4 vCPU, 16 GiB',
  'm6i.2xlarge': '8 vCPU, 32 GiB',
  'r6i.xlarge': '4 vCPU, 32 GiB',
};

export function ec2Label(type: string) {
  return Object.hasOwn(capacity, type)
    ? type + ' · ' + capacity[type as keyof typeof capacity]
    : type;
}

export function deploymentSpecs(firm: {
  cloud_provider?: string; aws_machine_type?: string; aws_region?: string;
  gcp_machine_type?: string; gcp_zone?: string; boot_disk_gb?: number;
}) {
  const aws = firm.cloud_provider === 'aws';
  const size = firm.boot_disk_gb || '-';
  return {
    aws,
    machine: aws ? ec2Label(firm.aws_machine_type || '-') : firm.gcp_machine_type || '-',
    location: (aws ? firm.aws_region : firm.gcp_zone) || '-',
    disk: aws ? size + ' GiB gp3 EBS' : size + ' GB',
  };
}
