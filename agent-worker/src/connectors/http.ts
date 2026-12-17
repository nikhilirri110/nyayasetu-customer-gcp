export class ConnectorApiError extends Error {
  constructor(readonly provider: 'Google' | 'Microsoft', readonly status: number, message: string) {
    super(`${provider} service request failed (${status}): ${message}`);
  }
}
export function stripHtml(value: string): string {
  return value
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function bounded(value: string, max = 30_000): string {
  return value.length > max ? `${value.slice(0, max)}\n[truncated]` : value;
}

export async function readJson<T>(response: Response, provider: 'Google' | 'Microsoft'): Promise<T> {
  if (!response.ok) {
    let message = response.statusText || 'request rejected';
    try {
      const body = (await response.json()) as any;
      message = body?.error?.message || body?.error_description || body?.message || message;
    } catch {
      // Do not echo arbitrary provider response bodies; they can contain sensitive data.
    }
    throw new ConnectorApiError(provider, response.status, String(message).slice(0, 500));
  }
  return response.json() as Promise<T>;
}
