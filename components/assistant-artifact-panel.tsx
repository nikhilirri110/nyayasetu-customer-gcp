"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, Image as ImageIcon, Maximize2, PenLine, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { downloadDoc, ViewerContent } from "@/components/document-viewer/viewer-content"
import type { ViewerDoc } from "@/components/document-viewer/viewer-context"
import { EditorPane, type EditorPaneHandle } from "@/components/editor/editor-pane"
import { useCase } from "@/components/case-context"

/**
 * The artifact panel hosts either a read-only document preview (`kind:
 * 'doc'`, unchanged since Phase 2.4) or a live editor (`kind: 'editor'`,
 * Phase 2.6) — the two share the panel chrome but render completely
 * different bodies, hence the discriminated union rather than optional props.
 */
export type AssistantArtifact =
  | { kind: "doc"; doc: ViewerDoc }
  | { kind: "editor"; docId: string; title: string }

// Mirrors document-viewer.tsx's TabIcon — kept local (not exported from there)
// since the panel's chrome is deliberately independent of the overlay's tabs.
function ArtifactIcon({ doc }: { doc: ViewerDoc }) {
  const fileType = (doc.fileType ?? "").toLowerCase()
  const ext = doc.name.split(".").pop()?.toLowerCase() ?? ""

  if (fileType.includes("pdf") || ext === "pdf") {
    return <img src="/pdf.svg" alt="" className="h-4 w-4 shrink-0" />
  }
  if (fileType.includes("word") || ["docx", "docm", "doc"].includes(ext)) {
    return <img src="/word.svg" alt="" className="h-4 w-4 shrink-0" />
  }
  if (fileType.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
    return <ImageIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
  }
  return <img src="/file.svg" alt="" className="h-4 w-4 shrink-0" />
}

/**
 * Legora-style split-view artifact panel: hosts the same `ViewerContent` the
 * full-screen overlay uses (no new render logic), with a slim header for
 * download / expand-to-overlay / close. Single-doc — no tabs (that's the
 * overlay's job); opening a different doc while the panel is open just
 * replaces its content (see `key` below, which resets per-doc render state).
 */
export function AssistantArtifactPanel({
  artifact,
  onClose,
  onOpenFullScreen,
}: {
  artifact: AssistantArtifact
  onClose: () => void
  onOpenFullScreen: (doc: ViewerDoc) => void
}) {
  if (artifact.kind === "editor") {
    return <EditorArtifactPanel docId={artifact.docId} title={artifact.title} onClose={onClose} />
  }

  const { doc } = artifact
  return (
    <div className="flex h-full w-full flex-col border-l border-border bg-background">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <ArtifactIcon doc={doc} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={doc.name}>
          {doc.name}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Download" onClick={() => downloadDoc(doc)}>
            <Download className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open full screen"
            title="Open full screen"
            onClick={() => onOpenFullScreen(doc)}
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <ViewerContent key={doc.id ?? doc.url} doc={doc} />
      </div>
    </div>
  )
}

/**
 * Editor mode: a slim header (PenLine + title + "Open full page" + close)
 * over a compact `EditorPane`. `liveTitle` starts from the title the caller
 * knew at open-time (e.g. the chat title used for "Open in Editor") and is
 * kept in sync via `onTitleChange` once EditorPane loads/renames the doc.
 */
function EditorArtifactPanel({
  docId,
  title,
  onClose,
}: {
  docId: string
  title: string
  onClose: () => void
}) {
  const router = useRouter()
  const { selectedCase } = useCase()
  const [liveTitle, setLiveTitle] = React.useState(title)
  const paneRef = React.useRef<EditorPaneHandle>(null)

  return (
    <div className="flex h-full w-full flex-col border-l border-border bg-background">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <PenLine className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={liveTitle}>
          {liveTitle}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open full page"
            title="Open full page"
            onClick={async () => {
              if (!selectedCase?.id) {
                toast.error("Select a case first")
                return
              }
              try {
                await paneRef.current?.flushSave?.()
              } catch {
                // Proceed on error
              }
              router.push(`/dashboard/${selectedCase.id}/editor/${docId}`)
            }}
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <EditorPane ref={paneRef} key={docId} docId={docId} compact onTitleChange={setLiveTitle} />
      </div>
    </div>
  )
}
