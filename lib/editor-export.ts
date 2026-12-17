import type PocketBase from "pocketbase"

/**
 * Wraps an editor's serialized HTML into a full, minimally-styled standalone
 * document — inline styles so the result renders identically regardless of
 * where it's opened (downloaded file, vault preview, etc).
 */
export function exportHtml(title: string, html: string): string {
  const safeTitle = escapeHtml(title || "Untitled document")
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    color: #1a1a1a;
    background: #ffffff;
    max-width: 720px;
    margin: 2.5rem auto;
    padding: 0 1.5rem 4rem;
    line-height: 1.6;
    font-size: 16px;
  }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.5em 0 0.5em; font-weight: 700; }
  h1 { font-size: 1.75rem; }
  h2 { font-size: 1.4rem; }
  h3 { font-size: 1.15rem; }
  p { margin: 0 0 1em; }
  ul, ol { margin: 0 0 1em; padding-left: 1.5em; }
  blockquote {
    border-left: 3px solid #d0d0d0;
    margin: 1em 0;
    padding: 0.25em 1em;
    color: #555555;
  }
  a { color: #2563eb; }
  strong { font-weight: 700; }
  hr { border: none; border-top: 1px solid #e0e0e0; margin: 2em 0; }
</style>
</head>
<body>
${html}
</body>
</html>
`
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&": return "&amp;"
      case "<": return "&lt;"
      case ">": return "&gt;"
      case '"': return "&quot;"
      default: return "&#39;"
    }
  })
}

/** Triggers a client-side download of `text` as a file named `name`. */
export function downloadFile(name: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/**
 * Uploads the editor's HTML export into the case `documents` (vault)
 * collection at the root, using the exact same record shape the vault's own
 * upload flow uses (see components/file-upload.tsx) so the file behaves
 * identically to a manually-uploaded one (previewable, sits in the root
 * folder, etc).
 */
export async function saveHtmlToFiles(
  pb: PocketBase,
  caseId: string,
  userId: string,
  title: string,
  html: string
): Promise<void> {
  const safeName = (title || "Untitled document").trim() || "Untitled document"
  const fileName = `${safeName}.html`
  const fullHtml = exportHtml(title, html)
  const file = new File([fullHtml], fileName, { type: "text/html" })

  const formData = new FormData()
  formData.append("file", file)
  formData.append("name", fileName)
  formData.append("caseId", caseId)
  formData.append("uploadedBy", userId)
  formData.append("fileType", "text/html")
  formData.append("fileSize", file.size.toString())
  formData.append("parent", "")

  await pb.collection("documents").create(formData)
}
