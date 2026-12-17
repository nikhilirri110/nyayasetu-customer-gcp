"use client"

import { useCallback, useEffect, useState } from "react"
import { formatDistanceToNow } from "date-fns"
import { History, Loader2, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { listVersions, type DocVersion } from "@/lib/doc-versions"
import { isNotSetUp } from "@/lib/edit-as-doc"
import pb from "@/lib/pocketbase"
import type { JSONContent } from "@tiptap/core"

interface VersionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  docId: string
  /** Called with the snapshot's content when the user restores a version. */
  onRestore: (content: JSONContent) => void
}

/** Version-history list for a doc: pick a snapshot, restore it into the
 *  editor. Restoring replaces the live content (which autosaves as usual) —
 *  it never deletes newer snapshots, so a restore is itself undoable. */
export function VersionsDialog({ open, onOpenChange, docId, onRestore }: VersionsDialogProps) {
  const [versions, setVersions] = useState<DocVersion[] | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    listVersions(pb, docId)
      .then((v) => {
        if (!cancelled) setVersions(v)
      })
      .catch((err) => {
        console.error("Failed to load versions:", err)
        if (!cancelled) {
          setVersions([])
          toast.error(isNotSetUp(err) ? "Version history isn't set up on this workspace yet" : "Failed to load versions")
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, docId])

  const handleRestore = useCallback(
    (version: DocVersion) => {
      onRestore(version.content)
      onOpenChange(false)
      toast.success(`Restored "${version.label || "version"}"`)
    },
    [onRestore, onOpenChange]
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4" />
            Version history
          </DialogTitle>
          <DialogDescription>Restore a previous snapshot of this document.</DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : !versions?.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No versions yet. Versions are saved on export or via &quot;Save version&quot;.
          </p>
        ) : (
          <ScrollArea className="max-h-80">
            <ul className="space-y-1 pr-3">
              {versions.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{v.label || "Snapshot"}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(v.created), { addSuffix: true })}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" className="h-7 shrink-0" onClick={() => handleRestore(v)}>
                    <RotateCcw className="mr-1.5 size-3.5" />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  )
}
