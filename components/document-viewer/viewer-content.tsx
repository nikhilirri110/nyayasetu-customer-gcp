"use client"

import * as React from "react"
import { Download, ExternalLink, FileIcon, Loader2, RotateCw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useIsMobile } from "@/hooks/use-mobile"
import { withFileToken } from "@/lib/pb-files"
import type { ViewerDoc } from "./viewer-context"

// Plain `<a href download>` doesn't work here: the file lives on the
// PocketBase origin (not the app's), and browsers silently ignore the
// `download` attribute on cross-origin links — the tab just navigates to the
// raw file instead of saving it. Fetching the bytes ourselves and saving a
// same-origin blob URL forces a real download regardless of origin.
export async function downloadDoc(doc: ViewerDoc): Promise<void> {
  try {
    const res = await fetch(await withFileToken(doc.url))
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
    const blob = await res.blob()
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = doc.name
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (err) {
    console.error("Download failed:", err)
    toast.error("Download failed")
  }
}

// docx-preview renders DOCX into DOM; dynamic-import so it's client-only.
// Ported as-is from components/docx-preview-drawer.tsx.
const renderDocx = async (
  blob: Blob,
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement | null
) => {
  const docx = await import("docx-preview")
  await docx.renderAsync(blob, bodyContainer, styleContainer ?? undefined, {
    className: "docx-preview-document",
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,
    breakPages: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    // Without this docx-preview drops every <w:del> outright and renders each
    // <w:ins> as ordinary text — i.e. it shows the document with all changes
    // ACCEPTED. On a redlined file that is actively misleading: the deletions
    // vanish, and nothing marks the new text as new, so the preview and the
    // file Word opens disagree. On it, the library emits real <ins>/<del>
    // elements, styled to Word's convention by REDLINE_CSS below.
    renderChanges: true,
  })
  sanitizeRenderedLinks(bodyContainer)
}

const SAFE_LINK = /^(https?:|mailto:)/i

/**
 * docx-preview copies a hyperlink's target from the .docx straight into
 * a.href (raw DOM, so React's javascript: guard never sees it). A file from
 * the other side could carry javascript: or data: links that run in this
 * origin when clicked. Keep only http(s), mailto and in-document (#) links,
 * and open outside links in a new tab with no opener.
 */
export function sanitizeRenderedLinks(root: HTMLElement): void {
  for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href], area[href]")) {
    const raw = (a.getAttribute("href") || "").trim()
    if (raw.startsWith("#")) continue
    let ok = false
    try { ok = SAFE_LINK.test(new URL(raw, window.location.href).protocol) } catch { ok = false }
    if (!ok) { a.removeAttribute("href"); continue }
    a.setAttribute("target", "_blank")
    a.setAttribute("rel", "noopener noreferrer")
  }
  for (const el of root.querySelectorAll("[xlink\\:href], [formaction], [action]")) {
    el.removeAttribute("xlink:href"); el.removeAttribute("formaction"); el.removeAttribute("action")
  }
}

// Corrections that bring docx-preview's output in line with how Word lays the
// same file out. Redline styling: insertions underlined, deletions struck
// through, both in the reviewer's colour, with a changed-line bar in the
// margin. docx-preview emits bare <ins>/<del> carrying no styling — and its
// parser discards w:author/w:date, keeping only the children — so one colour
// for every reviewer is the only claim the data supports.
export const PREVIEW_CSS = `
/* docx-preview's base stylesheet sets hyphens:auto on the page unconditionally,
   so "execution" breaks as "execu-tion". Word leaves automatic hyphenation OFF
   unless the document turns it on with <w:autoHyphenation/>, which is rare and
   which docx-preview doesn't read anyway — so matching Word's default is right
   far more often than not. */
.docx-preview-body .docx-preview-document {
  hyphens: manual;
}
.docx-preview-body ins {
  color: #c00418;
  text-decoration: underline;
  text-decoration-skip-ink: none;
}
.docx-preview-body del {
  color: #c00418;
  text-decoration: line-through;
}
/* A section that omits <w:pgMar> gets Word's 1in default; docx-preview applies
   nothing, so the page renders edge-to-edge with no margin at all. This is a
   stylesheet rule (not inline) precisely so it LOSES to the padding
   docx-preview writes inline when the file does specify its margins — the
   fallback only fills in where the document is silent. The section is already
   border-box at the full page width, so the padding comes out of the page
   rather than widening it, exactly as Word lays it out. */
.docx-preview-body .docx-preview-document {
  padding: 1in;
}
/* :has() keeps this declarative — no post-render DOM walk to re-run on every
   re-render or re-fit. The bar sits in the page margin above, inside the
   section's own clip. */
.docx-preview-body p:has(> ins),
.docx-preview-body p:has(> del) {
  position: relative;
}
.docx-preview-body p:has(> ins)::before,
.docx-preview-body p:has(> del)::before {
  content: "";
  position: absolute;
  left: -14px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: #c00418;
}
`

// Word ships Calibri, Aptos, Cambria and friends; a browser without Office
// installed has none of them. CSS resolves an unavailable family to the
// browser's default font, which is a SERIF — so a Calibri document renders as
// Times New Roman and looks nothing like the same file in Word. Appending a
// fallback keeps the document's own font wherever it is actually installed and
// degrades to something of the same class where it isn't.
const SANS_FALLBACK = `"Segoe UI", system-ui, -apple-system, sans-serif`
const SERIF_FALLBACK = `"Times New Roman", Times, serif`

// Only fonts we can actually classify. An unrecognised family is left alone
// rather than guessed at — picking the wrong class would be a worse error than
// the browser default.
const SANS_FONTS = new Set([
  "calibri", "aptos", "aptos display", "segoe ui", "candara", "corbel",
  "tahoma", "verdana", "arial", "helvetica", "trebuchet ms",
])
const SERIF_FONTS = new Set([
  "cambria", "constantia", "georgia", "garamond", "book antiqua",
  "palatino linotype", "times new roman", "century schoolbook",
])

// Whether a family actually resolves on this machine. document.fonts.check()
// is NOT usable here: it only consults @font-face rules and reports every local
// family as available, so it answers "yes" for Calibri on a machine that renders
// it as Times. Measuring instead is the only reliable test — if the family
// resolves, its metrics differ from at least one generic we compare against.
const fontResolves = (() => {
  const cache = new Map<string, boolean>()
  return (family: string): boolean => {
    const key = family.toLowerCase()
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const ctx = document.createElement("canvas").getContext("2d")
    if (!ctx) return true // can't tell — leave the document's font alone
    const probe = "mmmmmmmmmmwwwwwwwwwwiiiiiiiiii0123456789"
    const widthOf = (f: string) => {
      ctx.font = `72px ${f}`
      return ctx.measureText(probe).width
    }
    // Two generics with very different metrics: a family that happens to match
    // one of them still differs from the other.
    const resolves =
      widthOf(`"${family}", monospace`) !== widthOf("monospace") ||
      widthOf(`"${family}", serif`) !== widthOf("serif")
    cache.set(key, resolves)
    return resolves
  }
})()

export function applyFontFallbacks(root: HTMLElement): void {
  if (typeof document === "undefined") return
  for (const el of root.querySelectorAll<HTMLElement>('[style*="font-family"]')) {
    const family = el.style.fontFamily
    if (!family) continue
    const first = family.split(",")[0].trim().replace(/^["']|["']$/g, "")
    if (!first) continue
    // Available — the document gets exactly what it asked for.
    if (fontResolves(first)) continue
    const fallback = SANS_FONTS.has(first.toLowerCase())
      ? SANS_FALLBACK
      : SERIF_FONTS.has(first.toLowerCase())
        ? SERIF_FALLBACK
        : null
    if (fallback) el.style.fontFamily = `${family}, ${fallback}`
  }
}

type DocCategory = "pdf" | "docx" | "image" | "other"

function getExtension(name: string): string {
  const idx = name.lastIndexOf(".")
  return idx === -1 ? "" : name.slice(idx + 1).toLowerCase()
}

function categorize(doc: ViewerDoc): DocCategory {
  const ft = (doc.fileType ?? "").toLowerCase()
  const ext = getExtension(doc.name)
  if (ft.includes("pdf") || ext === "pdf") return "pdf"
  if (
    ft.includes("wordprocessingml") ||
    ft.includes("msword") ||
    ft.includes("ms-word.document.macroenabled") ||
    ext === "docx" ||
    ext === "docm"
  ) {
    return "docx"
  }
  if (ft.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
    return "image"
  }
  return "other"
}

function LoadingOverlay() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/60">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

function LoadingPanel() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

function ErrorPanel({
  doc,
  message,
  onRetry,
}: {
  doc: ViewerDoc
  message?: string
  onRetry: () => void
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
      <FileIcon className="h-12 w-12 text-muted-foreground" />
      <p className="text-sm font-medium text-foreground">Unable to preview this document</p>
      {message && <p className="max-w-sm text-sm text-muted-foreground">{message}</p>}
      <div className="flex gap-2 pt-2">
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw className="h-4 w-4" />
          Retry
        </Button>
        <Button variant="outline" size="sm" onClick={() => downloadDoc(doc)}>
          <Download className="h-4 w-4" />
          Download
        </Button>
      </div>
    </div>
  )
}

function FallbackPanel({ doc, mobilePdf }: { doc: ViewerDoc; mobilePdf?: boolean }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
      <FileIcon className="h-12 w-12 text-muted-foreground" />
      <p className="max-w-sm truncate text-sm font-medium text-foreground">{doc.name}</p>
      <p className="text-sm text-muted-foreground">
        {mobilePdf ? "Preview isn't available on mobile" : "No inline preview available"}
      </p>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" size="sm" onClick={() => downloadDoc(doc)}>
          <Download className="h-4 w-4" />
          Download
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => window.open(doc.url, "_blank", "noopener,noreferrer")}
        >
          <ExternalLink className="h-4 w-4" />
          Open in tab
        </Button>
      </div>
    </div>
  )
}

function PdfContent({
  doc,
  iframeRef,
}: {
  doc: ViewerDoc
  iframeRef?: React.RefObject<HTMLIFrameElement | null>
}) {
  const [status, setStatus] = React.useState<"loading" | "ready" | "error">("loading")
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | undefined>(undefined)
  const [retryKey, setRetryKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    let localBlobUrl: string | null = null
    setStatus("loading")
    setError(undefined)
    setBlobUrl(null)

    withFileToken(doc.url)
      .then((url) => fetch(url))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
        return res.blob()
      })
      .then((blob) => {
        if (cancelled) return
        localBlobUrl = URL.createObjectURL(blob)
        setBlobUrl(localBlobUrl)
        setStatus("ready")
      })
      .catch((err) => {
        if (cancelled) return
        setError(`Failed to load document: ${err instanceof Error ? err.message : String(err)}`)
        setStatus("error")
      })

    return () => {
      cancelled = true
      if (localBlobUrl) URL.revokeObjectURL(localBlobUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.url, retryKey])

  if (status === "loading") return <LoadingPanel />
  if (status === "error") {
    return <ErrorPanel doc={doc} message={error} onRetry={() => setRetryKey((k) => k + 1)} />
  }
  return (
    <iframe
      ref={iframeRef}
      title={doc.name}
      src={blobUrl ?? undefined}
      className="h-full w-full border-0"
    />
  )
}

function DocxContent({ doc }: { doc: ViewerDoc }) {
  const [status, setStatus] = React.useState<"loading" | "ready" | "error">("loading")
  const [error, setError] = React.useState<string | undefined>(undefined)
  const [blob, setBlob] = React.useState<Blob | null>(null)
  const [containerReady, setContainerReady] = React.useState(false)
  const [retryKey, setRetryKey] = React.useState(0)
  const bodyRef = React.useRef<HTMLDivElement | null>(null)
  const styleRef = React.useRef<HTMLDivElement | null>(null)
  const scrollRef = React.useRef<HTMLDivElement | null>(null)

  // docx-preview renders a true-to-Word page (8.5in ≈ 816px) because ignoreWidth
  // is false — which is right in the full-screen overlay but overflows the
  // side-by-side artifact panel, clipping text and forcing horizontal scrolling.
  // Scale the page down to fit the available width, the way a document viewer
  // does. Never scale UP: an enlarged page looks blurry and unprofessional.
  const [scale, setScale] = React.useState(1)
  const pageWidthRef = React.useRef<number | null>(null)

  const fitToWidth = React.useCallback(() => {
    const el = scrollRef.current
    const pageWidth = pageWidthRef.current
    if (!el || !pageWidth) return
    // 32px for the p-4 gutter either side, plus 8px for the page's drop shadow and
    // subpixel rounding — without that margin the fit is 5px over and the panel
    // still shows a horizontal scrollbar, which is the whole thing we're removing.
    const available = el.clientWidth - 40
    if (available <= 0) return
    // Floor at 0.45 so a very narrow panel degrades to scrolling rather than to
    // text too small to read.
    setScale(Math.min(1, Math.max(0.45, available / pageWidth)))
  }, [])

  // Callback ref so we know when the body container is actually in the DOM.
  const setBodyRef = React.useCallback((el: HTMLDivElement | null) => {
    bodyRef.current = el
    setContainerReady(!!el)
  }, [])

  // 1) Fetch the blob.
  React.useEffect(() => {
    let cancelled = false
    setStatus("loading")
    setError(undefined)
    setBlob(null)

    withFileToken(doc.url)
      .then((url) => fetch(url))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
        return res.blob()
      })
      .then((b) => {
        if (!cancelled) setBlob(b)
      })
      .catch((err) => {
        if (cancelled) return
        setError(`Failed to load document: ${err instanceof Error ? err.message : String(err)}`)
        setStatus("error")
      })

    return () => {
      cancelled = true
    }
  }, [doc.url, retryKey])

  // 2) Once we have both the blob and a mounted container, render with docx-preview.
  React.useEffect(() => {
    if (!blob || !containerReady || !bodyRef.current) return

    const bodyEl = bodyRef.current
    const styleEl = styleRef.current
    bodyEl.innerHTML = ""
    if (styleEl) styleEl.innerHTML = ""
    // Measure the next document at 1:1, not through the previous one's scale.
    pageWidthRef.current = null
    setScale(1)

    renderDocx(blob, bodyEl, styleEl)
      .then(() => {
        // Read the page width once, after layout settles and while still unscaled.
        // It's a property of the document (Word's page size), so it never needs
        // re-measuring — only the container does, on resize.
        applyFontFallbacks(bodyEl)
        requestAnimationFrame(() => {
          // Measure the WRAPPER, not the page section. docx-preview nests
          // section.docx-preview-document (the 8.5in page) inside
          // .docx-preview-document-wrapper, which adds its own 30px padding
          // either side — so the section is 816px while the widest laid-out box
          // is 876px. Fitting to the section leaves the wrapper's padding
          // overflowing and the panel still shows a scrollbar.
          const page =
            bodyEl.querySelector<HTMLElement>(".docx-preview-document-wrapper") ??
            bodyEl.querySelector<HTMLElement>(".docx-preview-document")
          pageWidthRef.current = page?.getBoundingClientRect().width ?? null
          fitToWidth()
          setStatus("ready")
        })
      })
      .catch((err) => {
        setError(`Failed to render document: ${err instanceof Error ? err.message : String(err)}`)
        setStatus("error")
      })
  }, [blob, containerReady, fitToWidth])

  // Re-fit whenever the available width changes — dragging the artifact panel's
  // splitter, collapsing the sidebar, or resizing the window.
  React.useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(fitToWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitToWidth])

  if (status === "error") {
    return <ErrorPanel doc={doc} message={error} onRetry={() => setRetryKey((k) => k + 1)} />
  }

  return (
    <div ref={scrollRef} className="relative h-full w-full overflow-auto bg-muted">
      {/* Containers must be in DOM for docx-preview to render into refs. */}
      <div ref={styleRef} className="docx-preview-styles" />
      {/* After the library's own <style> block, so these win on equal specificity. */}
      <style>{PREVIEW_CSS}</style>
      {/* Padding sits OUTSIDE the scaled box so it stays a constant visual gutter
          instead of shrinking with the page. */}
      <div className="flex min-h-full justify-center p-4">
        <div
          ref={setBodyRef}
          className="docx-preview-body w-fit bg-background shadow-sm"
          // `zoom` rather than `transform: scale()`: zoom reflows, so the scroll
          // container's height tracks the scaled content automatically. A transform
          // leaves the original box height behind, which on a multi-page document
          // means a large dead area under the last page.
          style={{ zoom: scale }}
        />
      </div>
      {status === "loading" && <LoadingOverlay />}
    </div>
  )
}

function ImageContent({ doc }: { doc: ViewerDoc }) {
  const [status, setStatus] = React.useState<"loading" | "ready" | "error">("loading")
  const [retryKey, setRetryKey] = React.useState(0)

  if (status === "error") {
    return (
      <ErrorPanel
        doc={doc}
        onRetry={() => {
          setStatus("loading")
          setRetryKey((k) => k + 1)
        }}
      />
    )
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-auto bg-muted p-4">
      <img
        key={retryKey}
        src={doc.url}
        alt={doc.name}
        className="mx-auto max-h-full max-w-full object-contain"
        onLoad={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
      {status === "loading" && <LoadingOverlay />}
    </div>
  )
}

export function ViewerContent({
  doc,
  iframeRef,
}: {
  doc: ViewerDoc
  /** Only used for pdf docs — lets the toolbar call `contentWindow.print()`. */
  iframeRef?: React.RefObject<HTMLIFrameElement | null>
}) {
  const category = React.useMemo(() => categorize(doc), [doc])
  const isMobile = useIsMobile()

  // Android Chrome can't render PDFs inside an iframe at all, and iOS Safari
  // clips/mishandles them — so on mobile we skip the iframe entirely and
  // offer Download / Open in tab instead, same as the "no preview" fallback.
  if (category === "pdf" && isMobile) {
    return <FallbackPanel doc={doc} mobilePdf />
  }

  switch (category) {
    case "pdf":
      return <PdfContent doc={doc} iframeRef={iframeRef} />
    case "docx":
      return <DocxContent doc={doc} />
    case "image":
      return <ImageContent doc={doc} />
    default:
      return <FallbackPanel doc={doc} />
  }
}
