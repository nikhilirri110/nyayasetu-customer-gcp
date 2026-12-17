// Pure match-finding for the doc view's find & replace (unified-docs spec §2).
// Kept free of React/editor state so it's unit-testable: give it a ProseMirror
// doc node and a query, get absolute {from,to} positions back. Matches are
// found within single text nodes (a query spanning a mark boundary inside one
// paragraph still matches because ProseMirror splits text nodes only on marks
// — we search the concatenated text of each textblock, not each text node).

import type { Node as ProseMirrorNode } from "@tiptap/pm/model"

export interface DocMatch {
  from: number
  to: number
}

export function findMatches(doc: ProseMirrorNode, query: string, caseSensitive = false): DocMatch[] {
  const matches: DocMatch[] = []
  const trimmed = query
  if (!trimmed) return matches
  const q = caseSensitive ? trimmed : trimmed.toLowerCase()

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // Concatenate the block's inline text with per-child offsets so a match
    // crossing a bold/italic boundary is still found.
    let text = ""
    node.forEach((child) => {
      text += child.isText ? child.text ?? "" : "\u0000" // non-text inline (hard break) can't match
    })
    const haystack = caseSensitive ? text : text.toLowerCase()
    let idx = haystack.indexOf(q)
    while (idx !== -1) {
      // +1: positions inside the block start after its opening token.
      matches.push({ from: pos + 1 + idx, to: pos + 1 + idx + q.length })
      idx = haystack.indexOf(q, idx + Math.max(q.length, 1))
    }
    return false // don't descend into inline content again
  })

  return matches
}
