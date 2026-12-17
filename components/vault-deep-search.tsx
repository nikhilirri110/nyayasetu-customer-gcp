"use client"

import * as React from "react"
import { toast } from "sonner"
import { FileText, Loader2, RefreshCw, Search, Sparkles } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { pb } from "@/lib/pocketbase"
import { cn } from "@/lib/utils"
import { useCapabilities } from "@/components/capabilities-context"
import { terms } from '@/lib/os/country';

/**
 * Passage-level search across a matter's documents.
 *
 * The point of this control is the CITATION under each result. A vault search
 * that returns filenames tells a lawyer where to start reading; one that returns
 * "Master Services Agreement, §5.3(b), p.12" plus the paragraph tells them the
 * answer and where to verify it. That difference is the whole feature.
 *
 * It also carries the index state, because the honest failure mode here is "that
 * document has not been indexed yet", and a search box that silently returns
 * nothing in that case is worse than one that says so.
 */

interface Hit {
  chunkId: string
  documentId: string
  documentName: string
  heading: string
  pageFrom: number
  pageTo: number
  text: string
  citation: string
  matchedBy: ("semantic" | "keyword")[]
}

interface Coverage {
  documents: number
  indexed: number
  chunks: number
  pending: number
  failed: number
}

async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set("Authorization", `Bearer ${pb.authStore.token}`)
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json")
  const res = await fetch(path, { ...init, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${res.status})`)
  return data as T
}

export function VaultDeepSearch({
  caseId,
  onOpenDocument,
  className,
}: {
  caseId: string
  onOpenDocument?: (documentId: string, page: number) => void
  className?: string
}) {
  const { isCapabilityEnabled } = useCapabilities()
  const enabled = isCapabilityEnabled("semantic_search")

  const [query, setQuery] = React.useState("")
  const [hits, setHits] = React.useState<Hit[] | null>(null)
  const [mode, setMode] = React.useState<"hybrid" | "keyword" | "empty" | null>(null)
  const [searching, setSearching] = React.useState(false)
  const [coverage, setCoverage] = React.useState<Coverage | null>(null)
  const [indexing, setIndexing] = React.useState(false)

  const loadCoverage = React.useCallback(async () => {
    if (!caseId) return
    try {
      const data = await authed<{ coverage: Coverage | null }>(
        `/api/retrieval/index?caseId=${encodeURIComponent(caseId)}`,
      )
      setCoverage(data.coverage)
    } catch {
      // A missing index status is not worth interrupting anyone over — the
      // search box still works, it just cannot report coverage.
      setCoverage(null)
    }
  }, [caseId])

  React.useEffect(() => {
    if (enabled) void loadCoverage()
  }, [enabled, loadCoverage])

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (query.trim().length < 2) return
    setSearching(true)
    try {
      const data = await authed<{ hits: Hit[]; mode: typeof mode }>("/api/retrieval/search", {
        method: "POST",
        body: JSON.stringify({ caseId, query: query.trim() }),
      })
      setHits(data.hits)
      setMode(data.mode)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Search failed")
    } finally {
      setSearching(false)
    }
  }

  const index = async () => {
    setIndexing(true)
    try {
      await authed("/api/retrieval/index", { method: "POST", body: JSON.stringify({ caseId }) })
      toast.success("Indexing started — it runs in the background and you'll be notified when it finishes.")
      // The job is durable and can take minutes; poll once shortly after so the
      // counter moves without the user having to reload.
      setTimeout(() => void loadCoverage(), 8000)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start indexing")
    } finally {
      setIndexing(false)
    }
  }

  if (!enabled) return null

  const needsIndexing = coverage ? coverage.pending > 0 : false

  return (
    <div className={cn("space-y-3", className)}>
      <form onSubmit={search} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search inside the documents — a question, a defined term, a section number…"
            className="pl-9"
          />
        </div>
        <Button type="submit" disabled={searching || query.trim().length < 2}>
          {searching ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}
          Search
        </Button>
      </form>

      {coverage && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {coverage.indexed} of {coverage.documents} document{coverage.documents === 1 ? "" : "s"} indexed
            {coverage.chunks > 0 ? ` · ${coverage.chunks} passages` : ""}
          </span>
          {coverage.failed > 0 && <Badge variant="outline">{coverage.failed} failed</Badge>}
          {needsIndexing && (
            <Button size="sm" variant="ghost" className="h-6 px-2" onClick={index} disabled={indexing}>
              {indexing ? (
                <Loader2 className="mr-1.5 size-3 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 size-3" />
              )}
              Index {coverage.pending} new
            </Button>
          )}
        </div>
      )}

      {hits !== null && (
        <div className="space-y-2">
          {mode === "empty" ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              Nothing is indexed for this {terms().matter} yet. Index the vault to search inside the documents.
            </p>
          ) : !hits.length ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              No passages matched. Try the legal question rather than a keyword, or an exact defined term.
            </p>
          ) : (
            <>
              {mode === "keyword" && (
                <p className="text-xs text-muted-foreground">
                  Keyword-only results — semantic search is unavailable on this server.
                </p>
              )}
              {hits.map((hit) => (
                <button
                  key={hit.chunkId}
                  type="button"
                  onClick={() => onOpenDocument?.(hit.documentId, hit.pageFrom)}
                  className={cn(
                    "block w-full rounded-md border p-3 text-left transition-colors",
                    onOpenDocument ? "hover:bg-accent" : "cursor-default",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-sm font-medium">{hit.citation}</span>
                    {hit.matchedBy.includes("semantic") && hit.matchedBy.includes("keyword") && (
                      <Badge variant="secondary" className="ml-auto shrink-0 text-[10px]">
                        exact + semantic
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">
                    {hit.text}
                  </p>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
