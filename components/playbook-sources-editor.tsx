"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent } from "@/components/ui/card"
import { Plus, X } from "lucide-react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

interface Source {
  type: string
  label: string
  reference: string
}

interface SourcesEditorProps {
  value: Source[]
  onChange: (value: Source[]) => void
}

export function SourcesEditor({ value, onChange }: SourcesEditorProps) {
  const sources = value || []

  const addSource = () => {
    onChange([
      ...sources,
      {
        type: "",
        label: "",
        reference: "",
      },
    ])
  }

  const removeSource = (index: number) => {
    onChange(sources.filter((_, i) => i !== index))
  }

  const updateSource = (index: number, field: keyof Source, newValue: string) => {
    const newSources = [...sources]
    newSources[index] = {
      ...newSources[index],
      [field]: newValue,
    }
    onChange(newSources)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label className="text-base font-semibold">Sources</Label>
        <Button type="button" variant="outline" size="sm" onClick={addSource}>
          <Plus className="h-4 w-4 mr-2" />
          Add Source
        </Button>
      </div>

      {sources.length === 0 ? (
        <div className="text-center py-4 text-muted-foreground text-sm">
          No sources defined. Click &quot;Add Source&quot; to get started.
        </div>
      ) : (
        <div className="border rounded-md overflow-hidden">
          <ScrollArea className="h-[400px]">
            <div className="space-y-3 p-4">
              {sources.map((source, index) => (
                <Card key={index}>
                  <CardContent className="pt-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-medium">Source {index + 1}</Label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeSource(index)}
                          className="h-8 w-8"
                        >
                          <X className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>

                      <div className="space-y-2">
                        <Label>Type</Label>
                        <Select
                          value={source.type}
                          onValueChange={(value) => updateSource(index, "type", value)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select type..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="statute">Statute</SelectItem>
                            <SelectItem value="case">Case</SelectItem>
                            <SelectItem value="regulation">Regulation</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Label</Label>
                        <Input
                          value={source.label}
                          onChange={(e) => updateSource(index, "label", e.target.value)}
                          placeholder="e.g., New Jersey Tort Claims Act"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label>Reference</Label>
                        <Input
                          value={source.reference}
                          onChange={(e) => updateSource(index, "reference", e.target.value)}
                          placeholder="e.g., N.J.S.A. 59:8-8 (90-day rule)"
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  )
}

