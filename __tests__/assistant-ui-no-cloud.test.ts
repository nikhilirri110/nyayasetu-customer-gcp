// assistant-ui is used for presentation only. Its optional hosted features
// (Assistant Cloud, remote thread lists, the assistant transport runtime, the
// cloud renderer) would send conversation data to a third party, so no app code
// may import them. Nyaya Setu's conversation stays with the firm's own services.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = /AssistantCloud|useAssistantTransportRuntime|RemoteThreadList|CloudFileAttachmentAdapter|CloudRendererHost|cloud\.assistant-ui\.com|useChatRuntime|AssistantChatTransport/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'node_modules' || n.startsWith('.')) return [];
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mjs|js)$/.test(n) ? [p] : [];
  });
}

describe('assistant-ui stays local', () => {
  it('no app code imports hosted assistant-ui features', () => {
    const hits = ['app', 'components', 'lib', 'hooks']
      .flatMap((d) => files(join(__dirname, '..', d)))
      .filter((f) => FORBIDDEN.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
