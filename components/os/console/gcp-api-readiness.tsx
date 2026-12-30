import * as React from 'react';

export type GcpApiStatus = {
  api: string;
  required: boolean;
  status: 'enabled' | 'disabled' | 'unknown';
};

export type GcpPermissionGroup = {
  id: string;
  label: string;
  permissions: { permission: string; status: 'granted' | 'not_confirmed' | 'unknown' }[];
};

export function GcpPermissionReadiness({ groups }: { groups?: GcpPermissionGroup[] }) {
  return (
    <section className="space-y-2 rounded-lg border p-3" aria-label="Deployment service account permissions">
      <h3 className="text-sm font-medium">Deployment service account permissions</h3>
      <p className="text-xs text-muted-foreground">
        Verify GCP access checks ns-deployer on the project, the VM service account and the client secret. Conditional grants may require separate verification.
      </p>
      {!groups && <p className="text-sm text-muted-foreground">Not checked</p>}
      {groups?.map(group => {
        const allGranted = group.permissions.length > 0 && group.permissions.every(p => p.status === 'granted');
        const unknown = group.permissions.some(p => p.status === 'unknown');
        return (
          <details key={group.id} className="text-sm">
            <summary className="cursor-pointer">
              {group.label} â€” <span className={allGranted ? 'text-green-600' : 'text-muted-foreground'}>
                {allGranted ? 'Granted' : unknown ? 'Unknown' : 'Not confirmed'}
              </span>
            </summary>
            <ul className="ml-4 mt-1 space-y-1">
              {group.permissions.map(p => <li key={p.permission} className="break-all text-xs">
                <code>{p.permission}</code> â€” {p.status === 'granted' ? 'Granted' : p.status === 'unknown' ? 'Unknown' : 'Not confirmed'}
              </li>)}
            </ul>
          </details>
        );
      })}
    </section>
  );
}

export const CUSTOMER_GCP_APIS = [
  { api: 'compute.googleapis.com', label: 'Compute Engine', required: true },
  { api: 'secretmanager.googleapis.com', label: 'Secret Manager', required: true },
  { api: 'iam.googleapis.com', label: 'Identity and Access Management', required: true },
  { api: 'iamcredentials.googleapis.com', label: 'IAM Service Account Credentials', required: true },
  { api: 'serviceusage.googleapis.com', label: 'Service Usage', required: true },
  { api: 'cloudresourcemanager.googleapis.com', label: 'Cloud Resource Manager', required: true },
  { api: 'aiplatform.googleapis.com', label: 'Vertex AI', required: true },
];

export function GcpApiReadiness({ projectId, statuses }: { projectId: string; statuses?: GcpApiStatus[] }) {
  return (
    <section className="space-y-2 rounded-lg border p-3" aria-label="GCP API readiness">
      <h3 className="text-sm font-medium">GCP API readiness</h3>
      <p className="text-xs text-muted-foreground">Verify GCP access to check the customer project before building. Ask the client administrator to enable any disabled required APIs, then verify again. Unknown means the check could not confirm the status.</p>
      <ul className="space-y-2">
        {CUSTOMER_GCP_APIS.map(({ api, label, required }) => {
          const status = statuses?.find(s => s.api === api)?.status;
          const text = status === 'enabled' ? 'Enabled' : status === 'disabled' ? 'Disabled' : statuses ? 'Unknown' : 'Not checked';
          return (
            <li key={api} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{label} <span className="text-xs text-muted-foreground">{required ? 'Required' : 'Enabled during deployment if needed'}</span></span>
              <span className={status === 'enabled' ? 'text-green-600' : status === 'disabled' && required ? 'text-red-600' : 'text-muted-foreground'}>{text}</span>
              {(status === 'disabled' || status === 'unknown') && projectId && (
                <a className="text-xs underline" target="_blank" rel="noreferrer"
                  href={`https://console.cloud.google.com/apis/library/${api}?project=${encodeURIComponent(projectId)}`}>Open in GCP</a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
