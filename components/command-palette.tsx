"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  BrainIcon, FolderIcon, FolderOpenIcon, Table2Icon, MicIcon, FileTextIcon,
  MessageSquarePlus, PenLineIcon, UploadIcon, Briefcase,
} from "lucide-react"
import pb from "@/lib/pocketbase"
import { useCase } from "@/components/case-context"
import { useCapabilities } from "@/components/capabilities-context"
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput,
  CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command"

type FileHit = { id: string; name: string }

export function CommandPalette() {
  const router = useRouter()
  const { selectedCase, cases, setSelectedCase } = useCase()
  const { isCapabilityEnabled } = useCapabilities()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [files, setFiles] = React.useState<FileHit[]>([])

  // ⌘K / Ctrl-K + the sidebar Search row's custom event
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener("keydown", onKey)
    window.addEventListener("open-command-palette", onOpen)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("open-command-palette", onOpen)
    }
  }, [])

  // Debounced file search in the active case (>=2 chars)
  React.useEffect(() => {
    if (!open || !selectedCase || query.trim().length < 2) {
      setFiles([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const safe = query.trim().replace(/"/g, "")
        const res = await pb.collection("documents").getList<FileHit>(1, 8, {
          filter: `caseId = "${selectedCase.id}" && name ~ "${safe}"`,
          fields: "id,name",
          sort: "-updated",
        })
        setFiles(res.items)
      } catch {
        setFiles([])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [open, query, selectedCase])

  const go = (href: string) => {
    setOpen(false)
    setQuery("")
    router.push(href)
  }
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : null

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Jump to pages, cases, and files">
      <CommandInput placeholder="Search pages, cases, files…" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        {base && (
          <CommandGroup heading="Pages">
            <CommandItem onSelect={() => go(`${base}/assistant`)}><BrainIcon />Assistant</CommandItem>
            <CommandItem onSelect={() => go(`${base}/vault`)}><FolderIcon />Files</CommandItem>
            {isCapabilityEnabled("tabular_review") ? <CommandItem onSelect={() => go(`${base}/review`)}><Table2Icon />Tabular Reviews</CommandItem> : null}
            {isCapabilityEnabled("intake") ? <CommandItem onSelect={() => go(`${base}/intake`)}><MicIcon />Intake</CommandItem> : null}
          </CommandGroup>
        )}
        {files.length > 0 && base && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Files">
              {files.map((f) => (
                <CommandItem key={f.id} value={`file-${f.id}-${f.name}`} onSelect={() => go(`${base}/vault?file=${f.id}`)}>
                  <FileTextIcon />
                  <span className="truncate">{f.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {cases.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Cases">
              {cases.slice(0, 8).map((c) => (
                <CommandItem
                  key={c.id}
                  value={`case-${c.id}-${c.name}`}
                  onSelect={() => {
                    setSelectedCase(c)
                    go(`/dashboard/${c.id}/assistant`)
                  }}
                >
                  <Briefcase />
                  <span className="truncate">{c.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {base && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Actions">
              <CommandItem onSelect={() => go(`${base}/assistant/new`)}><MessageSquarePlus />New chat</CommandItem>
              {isCapabilityEnabled("tabular_review") ? <CommandItem onSelect={() => go(`${base}/review?new=1`)}><Table2Icon />New tabular review</CommandItem> : null}
              {isCapabilityEnabled("editor") ? <CommandItem onSelect={() => go(`${base}/vault?newdoc=1`)}><PenLineIcon />New document</CommandItem> : null}
              {isCapabilityEnabled("intake") ? <CommandItem onSelect={() => go(`${base}/intake?new=1`)}><MicIcon />New intake session</CommandItem> : null}
              <CommandItem onSelect={() => go(`${base}/vault?upload=1`)}><UploadIcon />Upload files</CommandItem>
              <CommandItem
                onSelect={() => {
                  setOpen(false)
                  setQuery("")
                  window.dispatchEvent(new CustomEvent("open-files-drawer"))
                }}
              >
                <FolderOpenIcon />Browse files
              </CommandItem>
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  )
}
