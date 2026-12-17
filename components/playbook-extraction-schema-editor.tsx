"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Plus, X, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"

interface ExtractionSchemaEditorProps {
  value: any
  onChange: (value: any) => void
}

const FIELD_TYPES = ["string", "date", "boolean", "number", "string[]"]

export function ExtractionSchemaEditor({ value, onChange }: ExtractionSchemaEditorProps) {
  const schema = value || {}

  const addCategory = () => {
    const newCategory = `category_${Date.now()}`
    onChange({
      ...schema,
      [newCategory]: {},
    })
  }

  const removeCategory = (categoryName: string) => {
    const newSchema = { ...schema }
    delete newSchema[categoryName]
    onChange(newSchema)
  }

  const updateCategoryName = (oldName: string, newName: string) => {
    if (oldName === newName || !newName.trim()) return
    const newSchema = { ...schema }
    newSchema[newName] = newSchema[oldName]
    delete newSchema[oldName]
    onChange(newSchema)
  }

  const addField = (categoryName: string) => {
    const newField = `field_${Date.now()}`
    onChange({
      ...schema,
      [categoryName]: {
        ...(schema[categoryName] || {}),
        [newField]: "string",
      },
    })
  }

  const removeField = (categoryName: string, fieldName: string) => {
    const newCategory = { ...(schema[categoryName] || {}) }
    delete newCategory[fieldName]
    onChange({
      ...schema,
      [categoryName]: newCategory,
    })
  }

  const updateFieldName = (categoryName: string, oldName: string, newName: string) => {
    if (oldName === newName || !newName.trim()) return
    const category = { ...(schema[categoryName] || {}) }
    category[newName] = category[oldName]
    delete category[oldName]
    onChange({
      ...schema,
      [categoryName]: category,
    })
  }

  const updateFieldType = (categoryName: string, fieldName: string, fieldType: string) => {
    onChange({
      ...schema,
      [categoryName]: {
        ...(schema[categoryName] || {}),
        [fieldName]: fieldType,
      },
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label className="text-base font-semibold">Extraction Schema</Label>
        <Button type="button" variant="outline" size="sm" onClick={addCategory}>
          <Plus className="h-4 w-4 mr-2" />
          Add Category
        </Button>
      </div>

      {Object.keys(schema).length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          <p>No categories defined. Click &quot;Add Category&quot; to get started.</p>
        </div>
      ) : (
        <div className="border rounded-md overflow-hidden">
          <ScrollArea className="h-[600px]">
            <div className="space-y-4 p-4">
              {Object.entries(schema).map(([categoryName, fields]: [string, any]) => (
                <Card key={categoryName}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-1">
                        <Input
                          value={categoryName}
                          onChange={(e) => updateCategoryName(categoryName, e.target.value)}
                          className="font-semibold"
                          placeholder="Category name"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeCategory(categoryName)}
                        className="h-8 w-8"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(fields || {}).map(([fieldName, fieldType]: [string, any]) => (
                      <div key={fieldName} className="flex items-center gap-2">
                        <Input
                          value={fieldName}
                          onChange={(e) => updateFieldName(categoryName, fieldName, e.target.value)}
                          placeholder="Field name"
                          className="flex-1"
                        />
                        <Select
                          value={fieldType}
                          onValueChange={(value) => updateFieldType(categoryName, fieldName, value)}
                        >
                          <SelectTrigger className="w-32">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FIELD_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>
                                {type}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeField(categoryName, fieldName)}
                          className="h-8 w-8"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => addField(categoryName)}
                      className="w-full"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Add Field
                    </Button>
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

