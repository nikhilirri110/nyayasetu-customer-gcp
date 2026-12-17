import mammoth from "mammoth"
import type PocketBase from 'pocketbase';
import { config } from '../config.js';

/**
 * Extract text content from a file buffer based on its MIME type / extension.
 * Supports: PDF, DOCX, DOC, TXT, MD, CSV, JSON, XML
 *
 * Each format is wrapped in its own try/catch so a single file failure
 * never crashes the entire batch.
 */
export async function extractTextFromBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  fileType: string
): Promise<{ text: string; status: "success" | "unsupported" | "error"; error?: string }> {
  const lowerName = fileName.toLowerCase()
  const lowerType = fileType.toLowerCase()

  // Convert to Node Buffer once - needed by both pdf-parse and mammoth
  const nodeBuffer = Buffer.from(buffer)

  // PDF — use unpdf (no workers needed, works in Node.js/Next.js)
  if (lowerName.endsWith(".pdf") || lowerType.includes("pdf")) {
    try {
      const { extractText } = await import("unpdf")
      const uint8 = new Uint8Array(buffer)
      const result = await extractText(uint8)
      // result.text may be a string or string[] depending on version
      const text = Array.isArray(result.text)
        ? result.text.join("\n\n")
        : String(result.text || "")
      return { text, status: "success" }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`PDF parse failed for ${fileName}:`, msg)
      return { text: "", status: "error", error: `PDF parse failed: ${msg}` }
    }
  }

  // DOCX / DOC (Office Open XML)
  if (
    lowerName.endsWith(".docx") ||
    lowerName.endsWith(".doc") ||
    lowerType.includes("wordprocessingml") ||
    lowerType.includes("officedocument") ||
    lowerType.includes("msword")
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer: nodeBuffer })
      return { text: result.value || "", status: "success" }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`DOCX parse failed for ${fileName}:`, msg)
      return { text: "", status: "error", error: `DOCX parse failed: ${msg}` }
    }
  }

  // Plain text variants
  if (
    lowerName.endsWith(".txt") ||
    lowerName.endsWith(".md") ||
    lowerName.endsWith(".csv") ||
    lowerName.endsWith(".json") ||
    lowerName.endsWith(".xml") ||
    lowerName.endsWith(".log") ||
    lowerType.includes("text/")
  ) {
    try {
      const text = new TextDecoder("utf-8").decode(buffer)
      return { text, status: "success" }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { text: "", status: "error", error: `Text decode failed: ${msg}` }
    }
  }

  return { text: "", status: "unsupported", error: `Unsupported file type: ${fileType}` }
}

/**
 * Construct the PocketBase file URL for a document record.
 */
export function getDocumentFileUrl(documentRecord: any): string {
  if (!documentRecord.file) return ""
  const pbUrl = config.pocketbaseUrl;

  if (typeof documentRecord.file === "string") {
    return `${pbUrl}/api/files/documents/${documentRecord.id}/${documentRecord.file}`
  }
  if (
    typeof documentRecord.file === "object" &&
    documentRecord.file !== null
  ) {
    if ("url" in documentRecord.file) return documentRecord.file.url
    if ("filename" in documentRecord.file) {
      return `${pbUrl}/api/files/documents/${documentRecord.id}/${documentRecord.file.filename}`
    }
  }
  return ""
}

/**
 * Fetch a document from PocketBase and extract its text content.
 * Returns the extracted text (truncated to maxLength) or a fallback string.
 * Never throws — all errors are captured in the return value.
 */
export async function fetchDocumentText(
  pb: PocketBase,
  documentId: string,
  maxLength = 30000
): Promise<{
  text: string
  fileName: string
  fileType: string
  success: boolean
  error?: string
}> {
  let documentRecord: any
  try {
    documentRecord = await pb.collection("documents").getOne(documentId)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      text: "",
      fileName: "",
      fileType: "",
      success: false,
      error: `Document not found: ${msg}`,
    }
  }

  const fileUrl = getDocumentFileUrl(documentRecord)
  const fileName = documentRecord.name || `document-${documentId}`
  const fileType = documentRecord.fileType || ""

  if (!fileUrl) {
    return {
      text: "",
      fileName,
      fileType,
      success: false,
      error: "Could not construct file URL",
    }
  }

  // Vault files are protected, so a bare /api/files URL is rejected — sign it
  // with a short-lived file token, the same way fileUrlFor and fetchVaultBytes
  // already do. Falls back to the unsigned URL if issuance fails, so a PB
  // hiccup surfaces as the real HTTP error below rather than as a missing URL.
  let signedUrl = fileUrl
  try {
    const token = await pb.files.getToken()
    if (token) signedUrl += `${fileUrl.includes("?") ? "&" : "?"}token=${token}`
  } catch {
    /* unsigned fallback */
  }

  try {
    const response = await fetch(signedUrl)
    if (!response.ok) {
      return {
        text: `Document: ${fileName}\nType: ${fileType}`,
        fileName,
        fileType,
        success: false,
        error: `File download failed: HTTP ${response.status}`,
      }
    }

    const arrayBuffer = await response.arrayBuffer()
    const result = await extractTextFromBuffer(arrayBuffer, fileName, fileType)

    if (result.status === "success" && result.text) {
      return {
        text: result.text.substring(0, maxLength),
        fileName,
        fileType,
        success: true,
      }
    }

    if (result.status === "error") {
      // Extraction failed but we can still try plain text fallback
      try {
        const fallbackText = new TextDecoder("utf-8").decode(arrayBuffer)
        const cleaned = fallbackText.substring(0, maxLength)
        // Only use fallback if it looks like real text (not binary garbage)
        if (cleaned.length > 0 && /[\x20-\x7E]/.test(cleaned.substring(0, 100))) {
          return {
            text: cleaned,
            fileName,
            fileType,
            success: true,
          }
        }
      } catch {
        // ignore fallback failure
      }
      return {
        text: `Document: ${fileName}\nType: ${fileType}`,
        fileName,
        fileType,
        success: false,
        error: result.error,
      }
    }

    // Unsupported format — try plain text fallback
    try {
      const fallbackText = new TextDecoder("utf-8").decode(arrayBuffer)
      return {
        text: fallbackText.substring(0, maxLength),
        fileName,
        fileType,
        success: true,
      }
    } catch {
      return {
        text: `Document: ${fileName}\nType: ${fileType}`,
        fileName,
        fileType,
        success: false,
        error: "Unsupported format and text fallback failed",
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`Failed to extract document text for ${fileName}:`, msg)
    return {
      text: `Document: ${fileName}\nType: ${fileType}`,
      fileName,
      fileType,
      success: false,
      error: msg,
    }
  }
}
