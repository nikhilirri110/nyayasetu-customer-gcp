'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftIcon, LockIcon, MessageSquareOff, RefreshCwIcon, ServerCrashIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ChatAccessFailure } from '@/lib/assistant-utils';

/**
 * Shown when the chat behind a /dashboard/[caseId]/assistant/[threadId] URL
 * can't be opened. Three cases, deliberately worded differently — the whole
 * point is to never assert something we don't know:
 *
 * - `not-found`: gone for good (deleted, stale bookmark, an id from another
 *   environment). Offer a way back, not a retry.
 * - `no-access`: the read was rejected but we had no token, so "deleted" and
 *   "not yours" are indistinguishable. Say neither.
 * - `unavailable`: we couldn't reach PocketBase. The conversation is probably
 *   fine, so reassure and offer a retry.
 *
 * Previously all three rendered as an empty chat that looked brand new, and the
 * first message the user sent came back as a bare 404.
 */
const COPY: Record<ChatAccessFailure, { icon: typeof LockIcon; title: string; body: string; retry: boolean }> = {
  'not-found': {
    icon: MessageSquareOff,
    title: 'This chat no longer exists',
    body: 'It may have been deleted, or the link is out of date.',
    retry: false,
  },
  'no-access': {
    icon: LockIcon,
    title: "Can't open this chat",
    body: "We couldn't confirm you have access to this chat. Try again, or open it from your chat list.",
    retry: true,
  },
  unavailable: {
    icon: ServerCrashIcon,
    title: "Can't load this chat right now",
    body: "We couldn't reach the server. Your conversation is safe — try again in a moment.",
    retry: true,
  },
};

export default function ChatUnavailable({
  kind,
  caseId,
}: {
  kind: ChatAccessFailure;
  caseId: string;
}) {
  const router = useRouter();
  const { icon: Icon, title, body, retry } = COPY[kind];

  return (
    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
      <Icon className="mb-4 h-12 w-12 text-muted-foreground" />

      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{body}</p>

      <div className="mt-6 flex items-center gap-2">
        {retry && (
          <Button onClick={() => router.refresh()}>
            <RefreshCwIcon className="h-4 w-4" />
            Try again
          </Button>
        )}
        <Button asChild variant={retry ? 'outline' : 'default'}>
          <Link href={`/dashboard/${caseId}/assistant`}>
            <ArrowLeftIcon className="h-4 w-4" />
            Back to chats
          </Link>
        </Button>
      </div>
    </div>
  );
}
