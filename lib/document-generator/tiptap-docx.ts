/**
 * tiptap JSON → .docx (unified-docs spec §5). Powers "Open in Word" and
 * Export → .docx from the doc view. Self-contained on the `docx` package
 * (same as the rest of lib/document-generator) and tolerant by design:
 * an unknown block node degrades to a paragraph of its plain text rather
 * than being dropped, so future schema extensions can never silently lose
 * document content in an export.
 *
 * Import dynamically (`await import(...)`) — `docx` is heavy and only
 * needed on click.
 */
import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
  type ParagraphChild,
} from "docx"
import type { JSONContent } from "@tiptap/core"
import { LEGAL_FONT, LEGAL_FONT_SIZE } from "./constants"

const ORDERED_LIST_REF = "tiptap-ordered"

type Mark = NonNullable<NonNullable<JSONContent["marks"]>[number]>

const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
] as const

function alignmentFor(attrs: JSONContent["attrs"]): (typeof AlignmentType)[keyof typeof AlignmentType] | undefined {
  switch (attrs?.textAlign) {
    case "center":
      return AlignmentType.CENTER
    case "right":
      return AlignmentType.RIGHT
    case "justify":
      return AlignmentType.JUSTIFIED
    case "left":
      return AlignmentType.LEFT
    default:
      return undefined
  }
}

/** "12pt" | "16px" | "12" → docx half-points, or undefined if unparseable. */
function fontSizeToHalfPoints(raw: unknown): number | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined
  const s = String(raw).trim()
  const value = Number.parseFloat(s)
  if (!Number.isFinite(value) || value <= 0) return undefined
  const pt = s.endsWith("px") ? value * 0.75 : value
  return Math.round(pt * 2)
}

function normalizeHex(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const hex = raw.trim().replace(/^#/, "")
  return /^[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : undefined
}

/** Mutable subset of IRunOptions (whose fields are readonly) we assemble from marks. */
type RunOpts = {
  bold?: boolean
  italics?: boolean
  underline?: IRunOptions["underline"]
  strike?: boolean
  font?: string
  color?: string
  size?: number
  shading?: IRunOptions["shading"]
}

function runOptionsFor(marks: Mark[] | undefined): RunOpts {
  const opts: RunOpts = {}
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case "bold":
        opts.bold = true
        break
      case "italic":
        opts.italics = true
        break
      case "underline":
        opts.underline = {}
        break
      case "strike":
        opts.strike = true
        break
      case "code":
        opts.font = "Courier New"
        break
      case "textStyle": {
        const color = normalizeHex(mark.attrs?.color)
        if (color) opts.color = color
        if (typeof mark.attrs?.fontFamily === "string" && mark.attrs.fontFamily) {
          opts.font = mark.attrs.fontFamily.split(",")[0].trim().replace(/["']/g, "")
        }
        const size = fontSizeToHalfPoints(mark.attrs?.fontSize)
        if (size) opts.size = size
        break
      }
      case "highlight": {
        const fill = normalizeHex(mark.attrs?.color) ?? "FFFF00"
        opts.shading = { type: ShadingType.CLEAR, fill }
        break
      }
    }
  }
  return opts
}

function linkHref(marks: Mark[] | undefined): string | undefined {
  const link = marks?.find((m) => m.type === "link")
  const href = link?.attrs?.href
  return typeof href === "string" && href ? href : undefined
}

/** Inline children (text runs, hard breaks, hyperlinks) of a block node. */
function inlineChildren(node: JSONContent, base: RunOpts = {}): ParagraphChild[] {
  const children: ParagraphChild[] = []
  for (const child of node.content ?? []) {
    if (child.type === "text") {
      const opts = { ...base, ...runOptionsFor(child.marks as Mark[]) }
      const href = linkHref(child.marks as Mark[])
      const run = new TextRun({ text: child.text ?? "", ...opts })
      children.push(
        href ? new ExternalHyperlink({ children: [new TextRun({ text: child.text ?? "", ...opts, style: "Hyperlink" })], link: href }) : run
      )
    } else if (child.type === "hardBreak") {
      children.push(new TextRun({ break: 1 }))
    } else if (child.content) {
      // Unknown inline wrapper — recurse so its text still lands in the run.
      children.push(...inlineChildren(child, base))
    }
  }
  return children
}

function plainText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? ""
  return (node.content ?? []).map(plainText).join("")
}

interface Ctx {
  /** Restart-number instance for each ordered list encountered. */
  nextOrderedInstance: () => number
}

interface ListState {
  level: number
  ordered: boolean
  instance: number
}

function blockToDocx(node: JSONContent, ctx: Ctx, list?: ListState): (Paragraph | Table)[] {
  switch (node.type) {
    case "paragraph": {
      const numbering = list
        ? list.ordered
          ? { reference: ORDERED_LIST_REF, level: list.level, instance: list.instance }
          : undefined
        : undefined
      return [
        new Paragraph({
          children: inlineChildren(node),
          alignment: alignmentFor(node.attrs),
          ...(list && !list.ordered ? { bullet: { level: list.level } } : {}),
          ...(numbering ? { numbering } : {}),
          spacing: { after: 120 },
        }),
      ]
    }
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6)
      return [
        new Paragraph({
          children: inlineChildren(node, { bold: true }),
          heading: HEADINGS[level - 1],
          alignment: alignmentFor(node.attrs),
          spacing: { before: 240, after: 120 },
        }),
      ]
    }
    case "bulletList":
    case "orderedList": {
      const ordered = node.type === "orderedList"
      const instance = ordered ? ctx.nextOrderedInstance() : 0
      const level = list ? Math.min(list.level + 1, 8) : 0
      const out: (Paragraph | Table)[] = []
      for (const item of node.content ?? []) {
        // listItem children: first paragraph carries the marker; nested
        // lists/paragraphs keep flowing at the same level.
        for (const child of item.content ?? []) {
          if (child.type === "bulletList" || child.type === "orderedList") {
            out.push(...blockToDocx(child, ctx, { level, ordered, instance }))
          } else {
            out.push(...blockToDocx(child, ctx, { level, ordered, instance }))
          }
        }
      }
      return out
    }
    case "blockquote": {
      // Indented italic paragraphs read as a quote in Word.
      const out: (Paragraph | Table)[] = []
      for (const child of node.content ?? []) {
        if (child.type === "paragraph") {
          out.push(
            new Paragraph({
              children: inlineChildren(child, { italics: true }),
              indent: { left: 720 },
              spacing: { after: 120 },
            })
          )
        } else {
          out.push(...blockToDocx(child, ctx))
        }
      }
      return out
    }
    case "codeBlock":
      return [
        new Paragraph({
          children: [new TextRun({ text: plainText(node), font: "Courier New", size: LEGAL_FONT_SIZE - 4 })],
          shading: { type: ShadingType.CLEAR, fill: "F3F3F3" },
          spacing: { after: 120 },
        }),
      ]
    case "horizontalRule":
      return [
        new Paragraph({
          border: { bottom: { style: "single", size: 6, color: "999999", space: 1 } },
        }),
      ]
    case "table": {
      const rows: TableRow[] = []
      for (const row of node.content ?? []) {
        if (row.type !== "tableRow") continue
        const cells: TableCell[] = []
        for (const cell of row.content ?? []) {
          const isHeader = cell.type === "tableHeader"
          // Header cells: bold their inline content (on top of the shading) so
          // exported tables read like Word's own header rows.
          const boldInline = (c: JSONContent): JSONContent =>
            isHeader && c.type === "paragraph"
              ? {
                  ...c,
                  content: (c.content ?? []).map((inline) =>
                    inline.marks?.some((m) => m.type === "bold")
                      ? inline
                      : { ...inline, marks: [...(inline.marks ?? []), { type: "bold" }] }
                  ),
                }
              : c
          const cellBlocks = (cell.content ?? []).flatMap((c) => blockToDocx(boldInline(c), ctx))
          const paragraphs = cellBlocks.length
            ? cellBlocks
            : [new Paragraph({ children: [] })]
          cells.push(
            new TableCell({
              children: paragraphs,
              ...(isHeader ? { shading: { type: ShadingType.CLEAR, fill: "EFEFEF" } } : {}),
            })
          )
        }
        rows.push(new TableRow({ children: cells, tableHeader: row.content?.[0]?.type === "tableHeader" }))
      }
      return [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })]
    }
    case "hardBreak":
      return [new Paragraph({ children: [] })]
    default: {
      // Unknown block node: never drop content. If it has block children,
      // recurse; otherwise emit its plain text as a paragraph.
      const content = node.content ?? []
      const hasBlockChildren = content.some((c) => c.type !== "text" && c.type !== "hardBreak")
      if (hasBlockChildren) {
        return content.flatMap((c) => blockToDocx(c, ctx))
      }
      const text = plainText(node)
      return text ? [new Paragraph({ children: inlineChildren(node), spacing: { after: 120 } })] : []
    }
  }
}

export async function tiptapToDocx(json: JSONContent, { title }: { title: string }): Promise<Blob> {
  let orderedInstance = 0
  const ctx: Ctx = { nextOrderedInstance: () => orderedInstance++ }
  const blocks = (json.content ?? []).flatMap((node) => blockToDocx(node, ctx))

  const doc = new Document({
    title,
    numbering: {
      config: [
        {
          reference: ORDERED_LIST_REF,
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: LEGAL_FONT, size: LEGAL_FONT_SIZE },
        },
      },
    },
    sections: [
      {
        children: blocks.length ? blocks : [new Paragraph({ children: [] })],
      },
    ],
  })

  return Packer.toBlob(doc)
}
