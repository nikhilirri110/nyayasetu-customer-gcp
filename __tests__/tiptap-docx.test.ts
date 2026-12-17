import { describe, it, expect } from "vitest"
import JSZip from "jszip"
import { tiptapToDocx } from "@/lib/document-generator/tiptap-docx"
import type { JSONContent } from "@tiptap/core"

async function docXml(json: JSONContent): Promise<string> {
  const blob = await tiptapToDocx(json, { title: "Test doc" })
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const xml = await zip.file("word/document.xml")?.async("string")
  expect(xml, "word/document.xml missing from generated docx").toBeTruthy()
  return xml!
}

const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content })

describe("tiptapToDocx", () => {
  it("renders paragraphs with bold/italic/underline marks", async () => {
    const xml = await docXml(
      doc({
        type: "paragraph",
        content: [
          { type: "text", text: "plain " },
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          { type: "text", text: " italic", marks: [{ type: "italic" }] },
          { type: "text", text: " under", marks: [{ type: "underline" }] },
        ],
      })
    )
    expect(xml).toContain("plain")
    expect(xml).toContain("bold")
    expect(xml).toMatch(/<w:b\s*\/>/)
    expect(xml).toMatch(/<w:i\s*\/>/)
    expect(xml).toMatch(/<w:u\b/)
  })

  it("renders headings with heading styles", async () => {
    const xml = await docXml(
      doc({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Section One" }] })
    )
    expect(xml).toContain("Section One")
    expect(xml).toMatch(/w:val="Heading1"/)
  })

  it("renders bullet and ordered lists with all items", async () => {
    const xml = await docXml(
      doc(
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "first bullet" }] }] },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "second bullet" }] }] },
          ],
        },
        {
          type: "orderedList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "first number" }] }] },
          ],
        }
      )
    )
    expect(xml).toContain("first bullet")
    expect(xml).toContain("second bullet")
    expect(xml).toContain("first number")
    expect(xml).toMatch(/<w:numPr>/)
  })

  it("renders tables with cell content", async () => {
    const cell = (text: string): JSONContent => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    })
    const xml = await docXml(
      doc({
        type: "table",
        content: [
          { type: "tableRow", content: [{ ...cell("r1c1"), type: "tableHeader" }, { ...cell("r1c2"), type: "tableHeader" }] },
          { type: "tableRow", content: [cell("r2c1"), cell("r2c2")] },
        ],
      })
    )
    expect(xml).toMatch(/<w:tbl>/)
    for (const t of ["r1c1", "r1c2", "r2c1", "r2c2"]) expect(xml).toContain(t)
  })

  it("renders links as hyperlinks", async () => {
    const xml = await docXml(
      doc({
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "councilgpt",
            marks: [{ type: "link", attrs: { href: "https://councilgpt.com" } }],
          },
        ],
      })
    )
    expect(xml).toContain("councilgpt")
    expect(xml).toMatch(/<w:hyperlink/)
  })

  it("degrades unknown nodes to their plain text instead of dropping them", async () => {
    const xml = await docXml(
      doc({
        type: "someFutureBlock",
        content: [{ type: "text", text: "do not lose me" }],
      })
    )
    expect(xml).toContain("do not lose me")
  })

  it("renders blockquote and code block text", async () => {
    const xml = await docXml(
      doc(
        { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "quoted words" }] }] },
        { type: "codeBlock", content: [{ type: "text", text: "const x = 1" }] }
      )
    )
    expect(xml).toContain("quoted words")
    expect(xml).toContain("const x = 1")
  })
})
