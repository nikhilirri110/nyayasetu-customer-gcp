"use client"

import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

interface ExpectedInputEditorProps {
  value: any
  onChange: (value: any) => void
}

const ALLOWED_FILE_TYPES = ["pdf", "docx", "image", "csv"]

export function ExpectedInputEditor({ value, onChange }: ExpectedInputEditorProps) {
  const input = value || { type: "None" }

  const updateType = (type: string) => {
    if (type === "File") {
      onChange({
        type: "File",
        multiple: false,
        allowedTypes: [],
      })
    } else {
      onChange({ type })
    }
  }

  const updateMultiple = (multiple: boolean) => {
    onChange({
      ...input,
      multiple,
    })
  }

  const toggleAllowedType = (fileType: string) => {
    const currentTypes = input.allowedTypes || []
    const newTypes = currentTypes.includes(fileType)
      ? currentTypes.filter((t: string) => t !== fileType)
      : [...currentTypes, fileType]
    
    onChange({
      ...input,
      allowedTypes: newTypes,
    })
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Input Type</Label>
        <Select value={input.type || "None"} onValueChange={updateType}>
          <SelectTrigger>
            <SelectValue placeholder="Select input type..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="None">None</SelectItem>
            <SelectItem value="Text">Text</SelectItem>
            <SelectItem value="File">File</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {input.type === "File" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">File Input Settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <Label htmlFor="multiple-files">Allow Multiple Files</Label>
              <Switch
                id="multiple-files"
                checked={input.multiple || false}
                onCheckedChange={updateMultiple}
              />
            </div>

            <div className="space-y-2">
              <Label>Allowed File Types</Label>
              <div className="space-y-2">
                {ALLOWED_FILE_TYPES.map((fileType) => (
                  <div key={fileType} className="flex items-center space-x-2">
                    <Checkbox
                      id={`file-type-${fileType}`}
                      checked={(input.allowedTypes || []).includes(fileType)}
                      onCheckedChange={() => toggleAllowedType(fileType)}
                    />
                    <Label
                      htmlFor={`file-type-${fileType}`}
                      className="text-sm font-normal cursor-pointer"
                    >
                      {fileType.toUpperCase()}
                    </Label>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

