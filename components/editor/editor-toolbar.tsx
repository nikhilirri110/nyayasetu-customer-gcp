"use client"

import * as React from "react"
import type { Editor } from "@tiptap/react"
import { useEditorState } from "@tiptap/react"
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Eraser,
  Highlighter,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Outdent,
  Quote,
  Redo2,
  Search,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

const BLOCK_TYPES = [
  { value: "paragraph", label: "Normal" },
  { value: "h1", label: "Heading 1" },
  { value: "h2", label: "Heading 2" },
  { value: "h3", label: "Heading 3" },
  { value: "quote", label: "Quote" },
] as const

type BlockType = (typeof BLOCK_TYPES)[number]["value"]

const FONT_FAMILIES = [
  { value: "default", label: "Default" },
  { value: "Georgia", label: "Georgia" },
  { value: "Times New Roman", label: "Times New Roman" },
  { value: "Century Schoolbook", label: "Century Schoolbook" },
  { value: "Arial", label: "Arial" },
  { value: "Courier New", label: "Courier New" },
] as const

const FONT_SIZES = ["10", "11", "12", "14", "16", "18", "24"] as const

const TEXT_COLORS = [
  "#000000", "#434343", "#666666", "#999999",
  "#B80000", "#DB3E00", "#8B5A00", "#006B76",
  "#1273DE", "#004DCF", "#5300EB", "#006400",
] as const

const HIGHLIGHT_COLORS = [
  "#FFF176", "#A5D6A7", "#90CAF9", "#F48FB1", "#FFCC80", "#E1BEE7",
] as const

function ToolbarButton({
  active,
  disabled,
  onClick,
  label,
  children,
}: {
  active?: boolean
  disabled?: boolean
  onClick: () => void
  label: string
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn("size-8", active && "bg-accent text-primary")}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      aria-pressed={!!active}
      title={label}
    >
      {children}
    </Button>
  )
}

function SwatchGrid({
  colors,
  onPick,
  onClear,
  clearLabel,
}: {
  colors: readonly string[]
  onPick: (color: string) => void
  onClear: () => void
  clearLabel: string
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-6 gap-1.5">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            className="size-6 rounded border border-border transition-transform hover:scale-110"
            style={{ backgroundColor: c }}
            aria-label={c}
            onClick={() => onPick(c)}
          />
        ))}
      </div>
      <Button type="button" variant="ghost" size="sm" className="h-7 w-full justify-start text-xs" onClick={onClear}>
        {clearLabel}
      </Button>
    </div>
  )
}

/**
 * Word-style formatting ribbon for the doc view (unified-docs spec §2), sticky
 * just below the global header. Deliberately has NO ⌘K (or any) keybinding of
 * its own — popovers open by click only — so it can't fight the global command
 * palette. ⌘F find lives on the editor surface (find-replace-popover), not here;
 * the Search button just dispatches the same open event.
 *
 * `compact` (assistant artifact panel) keeps the short pre-ribbon feature set
 * and drops the sticky positioning.
 */
export function EditorToolbar({ editor, compact = false }: { editor: Editor | null; compact?: boolean }) {
  const [linkOpen, setLinkOpen] = React.useState(false)
  const [linkUrl, setLinkUrl] = React.useState("")

  const state = useEditorState({
    editor,
    selector: (ctx) => {
      const e = ctx.editor
      // In collaboration mode the editor is briefly not-ready while the Yjs
      // binding initializes (and transiently during teardown/recreate), where
      // e.can()/e.isActive() dereference a null view and throw. useEditorState
      // re-runs on every transaction, so returning null here just skips one
      // frame — the toolbar renders as soon as the view is live.
      if (!e || e.isDestroyed || !e.view) return null
      const can = () => {
        try {
          return e.can()
        } catch {
          return null
        }
      }
      const blockType: BlockType = e.isActive("heading", { level: 1 })
        ? "h1"
        : e.isActive("heading", { level: 2 })
        ? "h2"
        : e.isActive("heading", { level: 3 })
        ? "h3"
        : e.isActive("blockquote")
        ? "quote"
        : "paragraph"
      const align: "left" | "center" | "right" | "justify" = e.isActive({ textAlign: "center" })
        ? "center"
        : e.isActive({ textAlign: "right" })
        ? "right"
        : e.isActive({ textAlign: "justify" })
        ? "justify"
        : "left"
      const textStyle = e.getAttributes("textStyle")
      const rawSize = typeof textStyle.fontSize === "string" ? textStyle.fontSize : ""
      return {
        blockType,
        align,
        fontFamily: typeof textStyle.fontFamily === "string" ? textStyle.fontFamily : "",
        fontSize: rawSize.replace(/pt$/, ""),
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        highlight: e.isActive("highlight"),
        bulletList: e.isActive("bulletList"),
        orderedList: e.isActive("orderedList"),
        blockquote: e.isActive("blockquote"),
        link: e.isActive("link"),
        inTable: e.isActive("table"),
        canUndo: can()?.undo() ?? false,
        canRedo: can()?.redo() ?? false,
        canIndent: can()?.sinkListItem("listItem") ?? false,
        canOutdent: can()?.liftListItem("listItem") ?? false,
      }
    },
  })

  React.useEffect(() => {
    if (linkOpen && editor) {
      setLinkUrl((editor.getAttributes("link").href as string | undefined) || "")
    }
  }, [linkOpen, editor])

  if (!editor || !state) return null

  const setBlockType = (value: string) => {
    const chain = editor.chain().focus()
    if (value === "paragraph") {
      if (state.blockquote) chain.lift("blockquote")
      chain.setParagraph().run()
    } else if (value === "quote") {
      chain.setParagraph().setBlockquote().run()
    } else {
      const level = Number(value.slice(1)) as 1 | 2 | 3
      chain.setHeading({ level }).run()
    }
  }

  const applyLink = () => {
    const url = linkUrl.trim()
    if (!url) {
      editor.chain().focus().unsetLink().run()
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run()
    }
    setLinkOpen(false)
  }

  const full = !compact

  return (
    <div
      className={cn(
        "z-30 flex flex-wrap items-center gap-1 border-b bg-background",
        compact ? "gap-0.5 px-2 py-1" : "sticky top-12 px-3 py-1.5"
      )}
    >
      <ToolbarButton label="Undo (⌘Z)" disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}>
        <Undo2 className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Redo (⌘⇧Z)" disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()}>
        <Redo2 className="size-4" />
      </ToolbarButton>

      <Separator orientation="vertical" className="mx-1 h-6" />

      <Select value={state.blockType} onValueChange={setBlockType}>
        <SelectTrigger size="sm" className={cn("h-8", full ? "w-32" : "w-28")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {BLOCK_TYPES.map((t) => (
            <SelectItem key={t.value} value={t.value}>
              {t.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {full && (
        <>
          <Select
            value={state.fontFamily || "default"}
            onValueChange={(v) =>
              v === "default"
                ? editor.chain().focus().unsetFontFamily().run()
                : editor.chain().focus().setFontFamily(v).run()
            }
          >
            <SelectTrigger size="sm" className="h-8 w-40" aria-label="Font">
              <SelectValue placeholder="Font" />
            </SelectTrigger>
            <SelectContent>
              {FONT_FAMILIES.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  <span style={f.value === "default" ? undefined : { fontFamily: f.value }}>{f.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={FONT_SIZES.includes(state.fontSize as (typeof FONT_SIZES)[number]) ? state.fontSize : "12"}
            onValueChange={(v) => editor.chain().focus().setFontSize(`${v}pt`).run()}
          >
            <SelectTrigger size="sm" className="h-8 w-17" aria-label="Font size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FONT_SIZES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}

      <Separator orientation="vertical" className="mx-1 h-6" />

      <ToolbarButton label="Bold (⌘B)" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Italic (⌘I)" active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Underline (⌘U)" active={state.underline} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <UnderlineIcon className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Strikethrough" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Strikethrough className="size-4" />
      </ToolbarButton>

      {full && (
        <>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Text color" title="Text color">
                <Baseline className="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56" align="start">
              <SwatchGrid
                colors={TEXT_COLORS}
                onPick={(c) => editor.chain().focus().setColor(c).run()}
                onClear={() => editor.chain().focus().unsetColor().run()}
                clearLabel="Default color"
              />
            </PopoverContent>
          </Popover>

          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn("size-8", state.highlight && "bg-accent text-primary")}
                aria-label="Highlight"
                title="Highlight"
              >
                <Highlighter className="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56" align="start">
              <SwatchGrid
                colors={HIGHLIGHT_COLORS}
                onPick={(c) => editor.chain().focus().setHighlight({ color: c }).run()}
                onClear={() => editor.chain().focus().unsetHighlight().run()}
                clearLabel="No highlight"
              />
            </PopoverContent>
          </Popover>
        </>
      )}

      <Separator orientation="vertical" className="mx-1 h-6" />

      <ToolbarButton label="Bullet list (⌘⇧8)" active={state.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Numbered list (⌘⇧7)" active={state.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="size-4" />
      </ToolbarButton>
      {full && (
        <>
          <ToolbarButton label="Decrease indent" disabled={!state.canOutdent} onClick={() => editor.chain().focus().liftListItem("listItem").run()}>
            <Outdent className="size-4" />
          </ToolbarButton>
          <ToolbarButton label="Increase indent" disabled={!state.canIndent} onClick={() => editor.chain().focus().sinkListItem("listItem").run()}>
            <Indent className="size-4" />
          </ToolbarButton>
        </>
      )}
      {compact && (
        <ToolbarButton label="Blockquote" active={state.blockquote} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
          <Quote className="size-4" />
        </ToolbarButton>
      )}

      <Popover open={linkOpen} onOpenChange={setLinkOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn("size-8", state.link && "bg-accent text-primary")}
            aria-label="Link"
            title="Link"
          >
            <Link2 className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-2" align="start">
          <p className="text-xs font-medium text-muted-foreground">Link URL</p>
          <div className="flex gap-2">
            <Input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  applyLink()
                }
              }}
            />
            <Button size="sm" onClick={applyLink}>Apply</Button>
          </div>
          {state.link && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start text-destructive hover:text-destructive"
              onClick={() => {
                editor.chain().focus().unsetLink().run()
                setLinkOpen(false)
              }}
            >
              Remove link
            </Button>
          )}
        </PopoverContent>
      </Popover>

      <Separator orientation="vertical" className="mx-1 h-6" />

      <ToolbarButton label="Align left" active={state.align === "left"} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
        <AlignLeft className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Align center" active={state.align === "center"} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
        <AlignCenter className="size-4" />
      </ToolbarButton>
      <ToolbarButton label="Align right" active={state.align === "right"} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
        <AlignRight className="size-4" />
      </ToolbarButton>
      {full && (
        <ToolbarButton label="Justify" active={state.align === "justify"} onClick={() => editor.chain().focus().setTextAlign("justify").run()}>
          <AlignJustify className="size-4" />
        </ToolbarButton>
      )}

      {full && (
        <>
          <Separator orientation="vertical" className="mx-1 h-6" />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn("size-8", state.inTable && "bg-accent text-primary")}
                aria-label="Table"
                title="Table"
              >
                <TableIcon className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuItem
                onSelect={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              >
                Insert table
              </DropdownMenuItem>
              {state.inTable && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => editor.chain().focus().addRowAfter().run()}>Add row</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnAfter().run()}>Add column</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => editor.chain().focus().deleteRow().run()}>Delete row</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => editor.chain().focus().deleteColumn().run()}>Delete column</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => editor.chain().focus().deleteTable().run()}
                  >
                    Delete table
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <ToolbarButton
            label="Clear formatting"
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          >
            <Eraser className="size-4" />
          </ToolbarButton>

          <ToolbarButton
            label="Find & replace (⌘F)"
            onClick={() => window.dispatchEvent(new CustomEvent("open-doc-find"))}
          >
            <Search className="size-4" />
          </ToolbarButton>
        </>
      )}
    </div>
  )
}
