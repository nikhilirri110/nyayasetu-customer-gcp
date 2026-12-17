"use client"

// Doc-scoped "Ask LISA" chat rail (unified-docs spec §4). A lightweight chat
// bound to one document: every message rides the normal durable assistant path
// (/api/assistant → agent-worker, Sonnet orchestrator, vault tools + skills)
// with `docContext` so the worker injects the live doc text and the
// revised-doc handshake. When an answer contains a ```revised-doc block, the
// panel offers "Review changes" — which feeds the editor's redline review.

import * as React from "react"
import { useChat, type UIMessage } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { ArrowUp, FileDiff, Loader2, Sparkles, X } from "lucide-react"
import { Streamdown } from "streamdown"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { linkSafetyConfig } from "@/components/ai-elements/link-safety-modal"
import {
  CITATION_ALLOWED_TAGS,
  CITATION_REMARK_PLUGINS,
  SECONDARY_CITATION_COMPONENTS,
} from "@/lib/citations/streamdown-citations"
import pb from "@/lib/pocketbase"
import { cn } from "@/lib/utils"

const REVISED_DOC_RE = /```revised-doc\s*([\s\S]*?)```/

function textOf(message: UIMessage): string {
  return (message.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("")
}

async function getOrCreateDocChat(docId: string, docTitle: string, caseId: string): Promise<string> {
  const key = `doc-chat:${docId}`
  let cached: string | null = null
  try {
    cached = localStorage.getItem(key)
  } catch {
    // storage unavailable — create a fresh chat below
  }
  if (cached) {
    try {
      // Verify it still exists (may have been deleted).
      await pb.collection("chats").getOne(cached, { fields: "id" })
      return cached
    } catch (err) {
      const status = (err as { status?: number } | null)?.status
      // Only a 404 means the chat is gone. A transient network/auth failure
      // must NOT silently mint a new chat and orphan the doc's history.
      if (status !== 404) throw err
    }
  }
  const res = await fetch("/api/assistant/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${pb.authStore.token}`,
    },
    body: JSON.stringify({
      userId: pb.authStore.record?.id,
      caseId,
      metadata: { source: "doc", docId, title: `Doc: ${docTitle}` },
    }),
  })
  if (!res.ok) throw new Error("Failed to create doc chat")
  const { id } = await res.json()
  try {
    localStorage.setItem(key, id)
  } catch {
    // storage unavailable — a new chat next time, not fatal
  }
  return id
}

async function loadHistory(chatId: string): Promise<UIMessage[]> {
  try {
    const records = await pb.collection("chat_messages").getFullList({
      filter: pb.filter("chat_id = {:chatId}", { chatId }),
      sort: "created",
      fields: "id,role,content",
    })
    return (records as unknown as Array<{ id: string; role: string; content: string }>)
      .filter((r) => r.content && (r.role === "user" || r.role === "assistant"))
      .map((r) => ({
        id: r.id,
        role: r.role as "user" | "assistant",
        parts: [{ type: "text" as const, text: r.content }],
      }))
  } catch {
    return []
  }
}

interface DocChatPanelProps {
  docId: string
  docTitle: string
  caseId: string
  onProposeRevision: (html: string) => void
  onClose: () => void
}

export function DocChatPanel({ docId, docTitle, caseId, onProposeRevision, onClose }: DocChatPanelProps) {
  const [chatId, setChatId] = React.useState<string | null>(null)
  const [initial, setInitial] = React.useState<UIMessage[] | null>(null)
  const [draft, setDraft] = React.useState("")
  const scrollRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    let cancelled = false
    // Reset before loading: without this, switching docs mounts DocChatInner
    // with the PREVIOUS doc's chatId/history the instant the new id lands
    // (useChat treats `messages` as initial-only, so it never self-corrects).
    setChatId(null)
    setInitial(null)
    void (async () => {
      try {
        const id = await getOrCreateDocChat(docId, docTitle, caseId)
        if (cancelled) return
        const history = await loadHistory(id)
        if (cancelled) return
        setInitial(history)
        setChatId(id)
      } catch (err) {
        console.error("Failed to open doc chat:", err)
        if (!cancelled) toast.error("Couldn't open the doc assistant")
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  if (!chatId || initial === null) {
    return (
      <div className="flex w-80 shrink-0 items-center justify-center border-l bg-background">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    )
  }
  return (
    <DocChatInner
      key={chatId}
      chatId={chatId}
      caseId={caseId}
      docId={docId}
      initialMessages={initial}
      draft={draft}
      setDraft={setDraft}
      scrollRef={scrollRef}
      onProposeRevision={onProposeRevision}
      onClose={onClose}
    />
  )
}

function DocChatInner({
  chatId,
  caseId,
  docId,
  initialMessages,
  draft,
  setDraft,
  scrollRef,
  onProposeRevision,
  onClose,
}: {
  chatId: string
  caseId: string
  docId: string
  initialMessages: UIMessage[]
  draft: string
  setDraft: (v: string) => void
  scrollRef: React.RefObject<HTMLDivElement | null>
  onProposeRevision: (html: string) => void
  onClose: () => void
}) {
  const transport = React.useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/assistant",
        prepareSendMessagesRequest({ messages }) {
          return {
            headers: { Authorization: `Bearer ${pb.authStore.token}` },
            body: {
              message: messages[messages.length - 1],
              id: chatId,
              caseId,
              docContext: { docId },
            },
          }
        },
      }),
    [chatId, caseId, docId]
  )

  const { messages, sendMessage, status, error } = useChat({
    id: chatId,
    transport,
    messages: initialMessages,
    experimental_throttle: 50,
  })

  const busy = status === "submitted" || status === "streaming"

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, scrollRef])

  const handleSend = React.useCallback(() => {
    const text = draft.trim()
    if (!text || busy) return
    setDraft("")
    void sendMessage({ text })
  }, [draft, busy, sendMessage, setDraft])

  return (
    <div className="flex w-80 shrink-0 flex-col border-l bg-background">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Sparkles className="size-3.5 text-primary" />
          Ask LISA
        </p>
        <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Close doc assistant">
          <X className="size-4" />
        </Button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 && (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Ask about this document, request changes (&ldquo;make the indemnity cap mutual&rdquo;), or cross-check
            clauses against the case files.
          </p>
        )}
        {messages.map((m) => {
          const raw = textOf(m)
          if (m.role === "user") {
            return (
              <div key={m.id} className="ml-6 rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs whitespace-pre-wrap">
                {raw}
              </div>
            )
          }
          const match = raw.match(REVISED_DOC_RE)
          // Hide the (possibly still-streaming) revised-doc block from display.
          const display = raw.split("```revised-doc")[0].trim()
          const streamingRevision = !match && raw.includes("```revised-doc")
          return (
            <div key={m.id} className="mr-2 text-xs">
              {display && <Streamdown className="prose prose-xs max-w-none" linkSafety={linkSafetyConfig} remarkPlugins={CITATION_REMARK_PLUGINS as any} components={SECONDARY_CITATION_COMPONENTS} allowedTags={CITATION_ALLOWED_TAGS}>{display}</Streamdown>}
              {streamingRevision && (
                <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" />
                  Preparing revision…
                </p>
              )}
              {match && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-7 gap-1.5 text-xs"
                  onClick={() => onProposeRevision(match[1].trim())}
                >
                  <FileDiff className="size-3.5" />
                  Review changes in document
                </Button>
              )}
            </div>
          )
        })}
        {busy && messages[messages.length - 1]?.role === "user" && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            Thinking…
          </p>
        )}
        {error && <p className="text-xs text-destructive">Something went wrong — try again.</p>}
      </div>

      <div className="border-t p-2.5">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask about this document…"
          className="min-h-14 text-xs"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              handleSend()
            }
          }}
        />
        <Button
          size="sm"
          className="mt-1.5 h-7 w-full gap-1.5 text-xs"
          disabled={!draft.trim() || busy}
          onClick={handleSend}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowUp className="size-3.5" />}
          Send
        </Button>
      </div>
    </div>
  )
}
