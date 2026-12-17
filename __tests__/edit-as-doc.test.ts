// @vitest-environment jsdom
// (tiptap's generateJSON parses HTML via the DOM, so the conversion path
// needs a window — same reason the app only runs it client-side)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { findOrCreateEditorDocForFile } from "@/lib/edit-as-doc"

// Minimal PocketBase double: only the surface findOrCreateEditorDocForFile
// touches. `getFirstListItem` throwing {status: 404} is PB's "no match".
function makePb({ existing }: { existing?: { id: string } | null }) {
  const editorDocs = {
    getFirstListItem: vi.fn(async () => {
      if (existing) return existing
      const err: Error & { status?: number } = new Error("not found")
      err.status = 404
      throw err
    }),
    create: vi.fn(async (_body: Record<string, unknown>) => ({ id: "new-editor-doc" })),
  }
  const documents = {
    update: vi.fn(async () => ({})),
  }
  return {
    pb: {
      collection: (name: string) => {
        if (name === "editor_docs") return editorDocs
        if (name === "documents") return documents
        throw new Error(`unexpected collection ${name}`)
      },
    },
    editorDocs,
    documents,
  }
}

const txtDoc = { name: "notes.txt", fileType: "text/plain", url: "https://pb.test/f/notes.txt" }

describe("findOrCreateEditorDocForFile", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("hello world", { status: 200 }))
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns the existing linked editor doc without converting", async () => {
    const { pb, editorDocs } = makePb({ existing: { id: "existing-doc" } })
    const id = await findOrCreateEditorDocForFile(pb as never, {
      caseId: "case1",
      userId: "user1",
      doc: txtDoc,
      fileId: "file1",
    })
    expect(id).toBe("existing-doc")
    expect(editorDocs.getFirstListItem).toHaveBeenCalledWith('fileId = "file1"')
    expect(editorDocs.create).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("converts and creates a linked editor doc when none exists", async () => {
    const { pb, editorDocs, documents } = makePb({ existing: null })
    const id = await findOrCreateEditorDocForFile(pb as never, {
      caseId: "case1",
      userId: "user1",
      doc: txtDoc,
      fileId: "file1",
    })
    expect(id).toBe("new-editor-doc")
    const createBody = editorDocs.create.mock.calls[0]![0]
    expect(createBody.fileId).toBe("file1")
    expect(createBody.caseId).toBe("case1")
    expect(createBody.userId).toBe("user1")
    // Source file gets marked as having a canonical editable version.
    expect(documents.update).toHaveBeenCalledWith("file1", { docKind: "uploaded" })
  })

  it("still returns the new doc id when marking the source file fails", async () => {
    const { pb, documents } = makePb({ existing: null })
    documents.update.mockRejectedValueOnce(new Error("no docKind field yet"))
    const id = await findOrCreateEditorDocForFile(pb as never, {
      caseId: "case1",
      userId: "user1",
      doc: txtDoc,
      fileId: "file1",
    })
    expect(id).toBe("new-editor-doc")
  })
})
