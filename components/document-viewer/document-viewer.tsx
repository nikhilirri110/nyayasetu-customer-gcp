"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Download, ExternalLink, Image as ImageIcon, Loader2, PenLine, Printer, X } from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import pb from "@/lib/pocketbase"
import { useCase } from "@/components/case-context"
import { useUser } from "@/components/user-context"
import {
  createEditorDocFromFile,
  findOrCreateEditorDocForFile,
  getEditableKind,
  isNotSetUp,
  NOT_SET_UP_MESSAGE,
} from "@/lib/edit-as-doc"
import { useViewerState, type ViewerDoc } from "./viewer-context"
import { ViewerContent, downloadDoc } from "./viewer-content"

function TabIcon({ doc }: { doc: ViewerDoc }) {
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

function TabButton({
  tab,
  active,
  onSelect,
  onClose,
}: {
  tab: ViewerDoc
  active: boolean
  onSelect: () => void
  onClose: () => void
}) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onSelect()
    }
  }

  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={active}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={cn(
        "group flex max-w-[220px] shrink-0 cursor-pointer items-center gap-2 rounded-t-md border border-b-0 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        active
          ? "border-border bg-background text-foreground"
          : "border-transparent text-muted-foreground hover:bg-background/50 hover:text-foreground"
      )}
    >
      <TabIcon doc={tab} />
      <span className="truncate">{tab.name}</span>
      <button
        type="button"
        aria-label={`Close ${tab.name}`}
        onClick={(e) => {
          e.stopPropagation()
          onClose()
        }}
        className={cn(
          "rounded-sm p-0.5 opacity-0 hover:bg-muted-foreground/10 group-hover:opacity-100",
          active && "opacity-100"
        )}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

export function DocumentViewerOverlay() {
  const { tabs, activeIndex, isOpen, close, closeAll, closeTab, setActiveIndex } = useViewerState()
  const iframeRef = React.useRef<HTMLIFrameElement>(null)
  const activeDoc = tabs[activeIndex]
  const { selectedCase } = useCase()
  const { user } = useUser()
  const router = useRouter()
  const [isEditing, setIsEditing] = React.useState(false)
  const editableKind = activeDoc ? getEditableKind(activeDoc) : null

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow
    if (win) {
      win.focus()
      win.print()
    } else {
      window.print()
    }
  }

  // "Edit": resolves the active tab's file to its canonical editable doc
  // (converting exactly once — unified-docs spec §1) and navigates to the doc
  // view. The overlay only closes once the handoff actually succeeds, so a
  // failed conversion leaves the doc open rather than dropping the user with
  // nothing on screen.
  const handleEdit = async () => {
    if (!activeDoc) return
    const caseId = selectedCase?.id
    if (!caseId) {
      toast.error("Open a case to use the Editor")
      return
    }
    const userId = user?.id
    if (!userId) {
      toast.error("Session expired. Please log in again.")
      return
    }
    setIsEditing(true)
    try {
      const docId = activeDoc.id
        ? await findOrCreateEditorDocForFile(pb, { caseId, userId, doc: activeDoc, fileId: activeDoc.id })
        : await createEditorDocFromFile(pb, { caseId, userId, doc: activeDoc })
      closeAll()
      router.push(`/dashboard/${caseId}/docs/${docId}`)
    } catch (err) {
      console.error("Failed to edit document:", err)
      if (err instanceof Error && err.message === "This file type can't be edited") {
        toast.error(err.message)
      } else if (isNotSetUp(err)) {
        toast.error(NOT_SET_UP_MESSAGE)
      } else {
        toast.error("Failed to edit document")
      }
    } finally {
      setIsEditing(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && closeAll()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[92vh] w-[95vw] max-w-[95vw] flex-col gap-0 p-0 sm:w-[95vw] sm:max-w-[95vw]"
      >
        <DialogTitle className="sr-only">{activeDoc?.name ?? "Document viewer"}</DialogTitle>

        <div className="flex items-center border-b border-border bg-muted px-2 pt-2">
          <div role="tablist" className="flex flex-1 items-end gap-1 overflow-x-auto">
            {tabs.map((tab, i) => (
              <TabButton
                key={tab.id ?? tab.url}
                tab={tab}
                active={i === activeIndex}
                onSelect={() => setActiveIndex(i)}
                onClose={() => closeTab(i)}
              />
            ))}
          </div>

          <div className="ml-2 flex shrink-0 items-center gap-1 border-l border-border pb-2 pl-2">
            {editableKind && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Edit"
                disabled={isEditing}
                onClick={handleEdit}
              >
                {isEditing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Download"
              disabled={!activeDoc}
              onClick={() => activeDoc && downloadDoc(activeDoc)}
            >
              <Download className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Print"
              disabled={!activeDoc}
              onClick={handlePrint}
            >
              <Printer className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Open in tab"
              disabled={!activeDoc}
              onClick={() => activeDoc && window.open(activeDoc.url, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close all" onClick={closeAll}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1">
          {activeDoc && (
            <ViewerContent key={activeDoc.id ?? activeDoc.url} doc={activeDoc} iframeRef={iframeRef} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
