// @vitest-environment jsdom
import { describe, it, expect } from "vitest"
import { getSchema } from "@tiptap/core"
import { Node as PMNode } from "@tiptap/pm/model"
import { getEditorExtensions } from "@/components/editor/extensions"
import { findMatches } from "@/components/editor/find-replace"

const schema = getSchema(getEditorExtensions())

function makeDoc(json: object): PMNode {
  return PMNode.fromJSON(schema, json)
}

const para = (...content: object[]) => ({ type: "paragraph", content })
const text = (t: string, marks?: object[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) })

describe("findMatches", () => {
  it("finds all occurrences with correct positions", () => {
    const doc = makeDoc({ type: "doc", content: [para(text("the cat and the dog"))] })
    const matches = findMatches(doc, "the")
    expect(matches).toHaveLength(2)
    // Doc positions: paragraph opens at 0, text starts at 1.
    expect(matches[0]).toEqual({ from: 1, to: 4 })
    expect(matches[1]).toEqual({ from: 13, to: 16 })
    // Round-trip: slicing the doc text at those positions gives the query.
    expect(doc.textBetween(matches[1].from, matches[1].to)).toBe("the")
  })

  it("is case-insensitive by default and case-sensitive on request", () => {
    const doc = makeDoc({ type: "doc", content: [para(text("Contract and CONTRACT"))] })
    expect(findMatches(doc, "contract")).toHaveLength(2)
    expect(findMatches(doc, "CONTRACT", true)).toHaveLength(1)
  })

  it("matches across mark boundaries within a paragraph", () => {
    const doc = makeDoc({
      type: "doc",
      content: [para(text("inde"), text("mnity", [{ type: "bold" }]))],
    })
    const matches = findMatches(doc, "indemnity")
    expect(matches).toHaveLength(1)
    expect(doc.textBetween(matches[0].from, matches[0].to)).toBe("indemnity")
  })

  it("finds matches in separate paragraphs with block-relative positions", () => {
    const doc = makeDoc({
      type: "doc",
      content: [para(text("alpha")), para(text("alpha"))],
    })
    const matches = findMatches(doc, "alpha")
    expect(matches).toHaveLength(2)
    expect(doc.textBetween(matches[0].from, matches[0].to)).toBe("alpha")
    expect(doc.textBetween(matches[1].from, matches[1].to)).toBe("alpha")
  })

  it("returns nothing for an empty query", () => {
    const doc = makeDoc({ type: "doc", content: [para(text("anything"))] })
    expect(findMatches(doc, "")).toHaveLength(0)
  })
})
