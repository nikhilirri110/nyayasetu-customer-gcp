"use client"

import { useState, useEffect } from "react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Plus, X, Info, Sparkles, AlignLeft, List, ToggleLeft, Calendar, Tag, Tags, FileText, Edit, DollarSign } from "lucide-react"

export type ColumnConfig = {
  id: string
  label: string
  format: "text" | "bulleted-list" | "yes-no" | "date" | "tag" | "multiple-tags" | "verbatim" | "manual-input" | "single-select" | "number" | "currency"
  options?: string[]
  prompt: string
}

// Column with configuration - the new structure
export type ColumnWithConfig = {
  id: string
  name: string
  config?: ColumnConfig
}

interface ColumnConfigPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  columnName: string
  config: ColumnConfig | null
  onSave: (config: ColumnConfig, formatChanged: boolean) => void
}

const formatOptions = [
  { value: "text", label: "Text", icon: AlignLeft },
  { value: "bulleted-list", label: "Bulleted list", icon: List },
  { value: "yes-no", label: "Yes/No", icon: ToggleLeft },
  { value: "date", label: "Date", icon: Calendar },
  { value: "tag", label: "Tag", icon: Tag },
  { value: "multiple-tags", label: "Multiple tags", icon: Tags },
  { value: "verbatim", label: "Verbatim", icon: FileText },
  { value: "manual-input", label: "Manual input", icon: Edit },
  { value: "currency", label: "Currency", icon: DollarSign },
  // Legacy formats for backward compatibility
  { value: "single-select", label: "Single select", icon: Tag },
  { value: "number", label: "Number", icon: AlignLeft },
]

export function ColumnConfigPanel({
  open,
  onOpenChange,
  columnName,
  config,
  onSave,
}: ColumnConfigPanelProps) {
  const [label, setLabel] = useState(config?.label || columnName)
  const [format, setFormat] = useState<ColumnConfig["format"]>(config?.format || "text")
  const [options, setOptions] = useState<string[]>(config?.options || [])
  const [newOption, setNewOption] = useState("")
  const [prompt, setPrompt] = useState(
    config?.prompt || `Extract the ${columnName.toLowerCase()} from this document.`
  )

  // Reset state when panel opens or config/columnName changes
  useEffect(() => {
    if (open) {
      setLabel(config?.label || columnName)
      setFormat(config?.format || "text")
      setOptions(config?.options || [])
      setNewOption("")
      setPrompt(config?.prompt || `Extract the ${columnName.toLowerCase()} from this document.`)
    }
  }, [open, config, columnName])

  const handleAddOption = () => {
    if (newOption.trim() && !options.includes(newOption.trim())) {
      setOptions([...options, newOption.trim()])
      setNewOption("")
    }
  }

  const handleRemoveOption = (option: string) => {
    setOptions(options.filter((o) => o !== option))
  }

  const handleSave = () => {
    const originalFormat = config?.format || "text"
    const formatChanged = originalFormat !== format

    const configData: ColumnConfig = {
      id: config?.id || columnName,
      label,
      format,
      options: format === "multiple-tags" || format === "single-select" || format === "tag" ? options : undefined,
      prompt,
    }
    onSave(configData, formatChanged)
    // Don't show toast here - let the parent component handle it
    if (!formatChanged) {
      onOpenChange(false)
    }
  }

  const handleGeneratePrompt = () => {
    const examplePrompt = `What is the ${label.toLowerCase()} of each document listed? Please specify the ${label.toLowerCase()} for each file name provided.`
    setPrompt(examplePrompt)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{columnName}</SheetTitle>
          <SheetDescription>Configure this column&apos;s format, options, and AI extraction prompt.</SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Format */}
          <div className="space-y-2">
            <Label htmlFor="format">Format</Label>
            <Select value={format} onValueChange={(value) => setFormat(value as ColumnConfig["format"])}>
              <SelectTrigger id="format" className="w-full">
                {(() => {
                  const selectedOption = formatOptions.find((opt) => opt.value === format)
                  const Icon = selectedOption?.icon || AlignLeft
                  return (
                    <>
                      <Icon className="h-4 w-4" />
                      <SelectValue placeholder="Select format">
                        {selectedOption?.label || format}
                      </SelectValue>
                    </>
                  )
                })()}
              </SelectTrigger>
              <SelectContent>
                {formatOptions.map((opt) => {
                  const Icon = opt.icon || AlignLeft
                  return (
                    <SelectItem key={opt.value} value={opt.value}>
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4" />
                        <span>{opt.label}</span>
                      </div>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          {/* Options (for tags/select) */}
          {(format === "multiple-tags" || format === "single-select" || format === "tag") && (
            <div className="space-y-2">
              <Label>Options</Label>
              <div className="flex flex-wrap gap-2 mb-2">
                {options.map((option) => (
                  <Badge key={option} variant="secondary" className="gap-1">
                    {option}
                    <button
                      onClick={() => handleRemoveOption(option)}
                      className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Add option..."
                  value={newOption}
                  onChange={(e) => setNewOption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleAddOption()
                    }
                  }}
                />
                <Button type="button" variant="outline" size="icon" onClick={handleAddOption}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {/* Label */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label htmlFor="label">Label</Label>
              <Info className="h-3 w-3 text-muted-foreground" />
            </div>
            <Input
              id="label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Column label"
            />
          </div>

          {/* Prompt */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Label htmlFor="prompt">Prompt</Label>
                <Info className="h-3 w-3 text-muted-foreground" />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleGeneratePrompt}
                className="gap-1"
              >
                <Sparkles className="h-3 w-3" />
                Generate
              </Button>
            </div>
            <Textarea
              id="prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Enter the AI prompt for extracting data for this column..."
              rows={6}
              className="resize-none"
            />
            <p className="text-xs text-muted-foreground">
              This prompt will be used by the AI to extract information from documents for this column.
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-4">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
              Cancel
            </Button>
            <Button onClick={handleSave} className="flex-1">
              Save Configuration
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

