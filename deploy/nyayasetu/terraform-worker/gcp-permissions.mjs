// Project-level baseline from customer-gcp/setup-customer-project.sh.
// Resource-specific and conditional grants need separate verification.
export const PERMISSION_GROUPS = [
  { id: 'services', label: 'Service Usage', permissions: [
    'serviceusage.services.get', 'serviceusage.services.enable', 'serviceusage.services.list', 'resourcemanager.projects.get',
  ] },
  { id: 'secrets', label: 'Secret Manager', permissions: [
    'secretmanager.secrets.create', 'secretmanager.secrets.get', 'secretmanager.secrets.delete',
    'secretmanager.secrets.getIamPolicy', 'secretmanager.secrets.setIamPolicy',
  ] },
  { id: 'accounts', label: 'Service Accounts', permissions: [
    'iam.serviceAccounts.create', 'iam.serviceAccounts.get', 'iam.serviceAccounts.delete', 'iam.serviceAccounts.actAs',
  ] },
  { id: 'compute', label: 'Compute Engine and networking', permissions: [
    'compute.instances.create', 'compute.instances.get', 'compute.instances.getGuestAttributes',
    'compute.instances.delete', 'compute.instances.setLabels', 'compute.instances.setMetadata',
    'compute.instances.setServiceAccount', 'compute.instances.setTags', 'compute.disks.create',
    'compute.disks.get', 'compute.disks.delete', 'compute.disks.use', 'compute.firewalls.create',
    'compute.firewalls.get', 'compute.firewalls.update', 'compute.firewalls.delete',
    'compute.networks.updatePolicy', 'compute.networks.get', 'compute.networks.use',
    'compute.networks.useExternalIp', 'compute.subnetworks.get', 'compute.subnetworks.use',
    'compute.subnetworks.useExternalIp',
  ] },
  { id: 'lookup', label: 'Compute lookups', permissions: [
    'compute.projects.get', 'compute.firewalls.list', 'compute.zones.get', 'compute.machineTypes.get',
    'compute.images.get', 'compute.zoneOperations.get', 'compute.globalOperations.get',
  ] },
  { id: 'iam', label: 'Project IAM', permissions: [
    'resourcemanager.projects.getIamPolicy', 'resourcemanager.projects.setIamPolicy',
  ] },
];
