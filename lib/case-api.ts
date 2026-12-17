import { pb } from '@/lib/pocketbase';

export async function caseApiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!pb.authStore.isValid || !pb.authStore.token) throw new Error('You must be logged in');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${pb.authStore.token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${response.status})`);
  }
  return data as T;
}

export async function updateCaseRecord(caseId: string, update: Record<string, unknown>) {
  return caseApiRequest<{ case: Record<string, any> }>(`/api/cases/${caseId}`, {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
}

export async function deleteCaseRecord(caseId: string) {
  return caseApiRequest<{ success: boolean }>(`/api/cases/${caseId}`, { method: 'DELETE' });
}

