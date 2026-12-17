"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Plus, X, Trash2 } from "lucide-react"
import { TagInput } from "@/components/playbook-tag-input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

interface AutomationLogicEditorProps {
  value: any
  onChange: (value: any) => void
}

export function AutomationLogicEditor({ value, onChange }: AutomationLogicEditorProps) {
  const logic = value || { triggers: {}, outputs: {} }

  // Triggers
  const addTrigger = () => {
    const newTrigger = `trigger_${Date.now()}`
    onChange({
      ...logic,
      triggers: {
        ...(logic.triggers || {}),
        [newTrigger]: "",
      },
    })
  }

  const removeTrigger = (triggerName: string) => {
    const newTriggers = { ...(logic.triggers || {}) }
    delete newTriggers[triggerName]
    onChange({
      ...logic,
      triggers: newTriggers,
    })
  }

  const updateTriggerName = (oldName: string, newName: string) => {
    if (oldName === newName || !newName.trim()) return
    const newTriggers = { ...(logic.triggers || {}) }
    newTriggers[newName] = newTriggers[oldName]
    delete newTriggers[oldName]
    onChange({
      ...logic,
      triggers: newTriggers,
    })
  }

  const updateTriggerCondition = (triggerName: string, condition: string) => {
    onChange({
      ...logic,
      triggers: {
        ...(logic.triggers || {}),
        [triggerName]: condition,
      },
    })
  }

  // Outputs
  const updateOutputDocuments = (documents: string[]) => {
    onChange({
      ...logic,
      outputs: {
        ...(logic.outputs || {}),
        document_to_generate: documents,
      },
    })
  }

  const updateOutputField = (fieldName: string, value: string | boolean) => {
    onChange({
      ...logic,
      outputs: {
        ...(logic.outputs || {}),
        [fieldName]: value,
      },
    })
  }

  return (
    <div className="space-y-6">
      {/* Triggers Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Label className="text-base font-semibold">Triggers</Label>
          <Button type="button" variant="outline" size="sm" onClick={addTrigger}>
            <Plus className="h-4 w-4 mr-2" />
            Add Trigger
          </Button>
        </div>

        {Object.keys(logic.triggers || {}).length === 0 ? (
          <div className="text-center py-4 text-muted-foreground text-sm">
            No triggers defined. Click &quot;Add Trigger&quot; to get started.
          </div>
        ) : (
          <div className="border rounded-md overflow-hidden">
            <ScrollArea className="h-[400px]">
              <div className="space-y-3 p-4">
                {Object.entries(logic.triggers || {}).map(([triggerName, condition]: [string, any]) => (
                  <Card key={triggerName}>
                    <CardContent className="pt-4">
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <Input
                            value={triggerName}
                            onChange={(e) => updateTriggerName(triggerName, e.target.value)}
                            placeholder="Trigger name"
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeTrigger(triggerName)}
                            className="h-8 w-8"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                        <Textarea
                          value={condition}
                          onChange={(e) => updateTriggerCondition(triggerName, e.target.value)}
                          placeholder="Condition (e.g., tca_notice_timely == false)"
                          className="min-h-[60px] font-mono text-sm"
                        />
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </ScrollArea>
          </div>
        )}
      </div>

      {/* Outputs Section */}
      <div className="space-y-4">
        <Label className="text-base font-semibold">Outputs</Label>
        <Card>
          <CardContent className="pt-4 space-y-4">
            <div className="space-y-2">
              <Label>Documents to Generate</Label>
              <TagInput
                value={(logic.outputs || {}).document_to_generate || []}
                onChange={(value) => updateOutputDocuments(value)}
                placeholder="Add document type..."
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Dismissability Boolean</Label>
                <Select
                  value={
                    (logic.outputs || {}).dismissability_boolean === undefined || 
                    (logic.outputs || {}).dismissability_boolean === null
                      ? "unset"
                      : String((logic.outputs || {}).dismissability_boolean)
                  }
                  onValueChange={(value) => {
                    if (value === "unset") {
                      const newOutputs = { ...(logic.outputs || {}) }
                      delete newOutputs.dismissability_boolean
                      onChange({
                        ...logic,
                        outputs: newOutputs,
                      })
                    } else {
                      updateOutputField("dismissability_boolean", value === "true")
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">True</SelectItem>
                    <SelectItem value="false">False</SelectItem>
                    <SelectItem value="unset">Not Set</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Dismissability Reason</Label>
                <Input
                  value={(logic.outputs || {}).dismissability_reason || ""}
                  onChange={(e) => updateOutputField("dismissability_reason", e.target.value)}
                  placeholder="Reason for dismissability"
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

