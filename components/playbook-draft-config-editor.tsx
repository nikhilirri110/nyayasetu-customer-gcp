"use client"

import { useEffect } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { TagInput } from "@/components/playbook-tag-input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"

interface DraftConfigEditorProps {
  value: any
  onChange: (value: any) => void
  automationLogic?: any // To sync with document_to_generate
}

export function DraftConfigEditor({ value, onChange, automationLogic }: DraftConfigEditorProps) {
  const config = value || {}
  
  // Get document types from automation logic outputs
  const documentTypes = automationLogic?.outputs?.document_to_generate || []
  
  // Sync config with document types - add missing ones, remove orphaned ones
  useEffect(() => {
    if (documentTypes.length > 0) {
      const currentConfig = { ...config }
      let hasChanges = false
      
      // Add configs for new document types
      documentTypes.forEach((docType: string) => {
        if (!currentConfig[docType]) {
          currentConfig[docType] = {
            sections: [],
            tone: "",
            jurisdiction: "",
            captionRules: "",
          }
          hasChanges = true
        }
      })
      
      // Remove configs for document types that no longer exist
      Object.keys(currentConfig).forEach((key) => {
        if (!documentTypes.includes(key)) {
          delete currentConfig[key]
          hasChanges = true
        }
      })
      
      if (hasChanges) {
        onChange(currentConfig)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentTypes.join(",")]) // Only run when document types change
  
  const updateDocumentConfig = (docType: string, field: string, fieldValue: any) => {
    onChange({
      ...config,
      [docType]: {
        ...(config[docType] || {
          sections: [],
          tone: "",
          jurisdiction: "",
          captionRules: "",
        }),
        [field]: fieldValue,
      },
    })
  }
  
  // If no document types, show a message
  if (documentTypes.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground text-sm border rounded-lg">
        <p>No document types defined in Automation Logic outputs.</p>
        <p className="mt-2">Add document types in the &quot;Documents to Generate&quot; field above to configure draft settings.</p>
      </div>
    )
  }
  
  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        Configure draft settings for each document type. Settings are automatically synced with document types in Automation Logic.
      </div>
      
      <ScrollArea className="h-[600px]">
        <div className="space-y-4 pr-4">
          {documentTypes.map((docType: string) => {
            const docConfig = config[docType] || {
              sections: [],
              tone: "",
              jurisdiction: "",
              captionRules: "",
            }
            
            return (
              <Card key={docType}>
                <CardHeader>
                  <CardTitle className="text-base">{docType}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Sections */}
                  <div className="space-y-2">
                    <Label>Required Sections</Label>
                    <TagInput
                      value={docConfig.sections || []}
                      onChange={(value) => updateDocumentConfig(docType, "sections", value)}
                      placeholder="Add required section..."
                    />
                    <p className="text-xs text-muted-foreground">
                      Define the required sections for this document type (e.g., Introduction, Analysis, Conclusion)
                    </p>
                  </div>
                  
                  <Separator />
                  
                  {/* Tone */}
                  <div className="space-y-2">
                    <Label htmlFor={`${docType}-tone`}>Tone</Label>
                    <Select
                      value={docConfig.tone || ""}
                      onValueChange={(value) => updateDocumentConfig(docType, "tone", value)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select tone..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="formal">Formal</SelectItem>
                        <SelectItem value="professional">Professional</SelectItem>
                        <SelectItem value="persuasive">Persuasive</SelectItem>
                        <SelectItem value="neutral">Neutral</SelectItem>
                        <SelectItem value="concise">Concise</SelectItem>
                        <SelectItem value="authoritative">Authoritative</SelectItem>
                        <SelectItem value="diplomatic">Diplomatic</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Select the writing tone appropriate for this document type
                    </p>
                  </div>
                  
                  <Separator />
                  
                  {/* Jurisdiction */}
                  <div className="space-y-2">
                    <Label htmlFor={`${docType}-jurisdiction`}>Jurisdiction</Label>
                    <Input
                      id={`${docType}-jurisdiction`}
                      value={docConfig.jurisdiction || ""}
                      onChange={(e) => updateDocumentConfig(docType, "jurisdiction", e.target.value)}
                      placeholder="e.g., California, Federal, New York"
                    />
                    <p className="text-xs text-muted-foreground">
                      Specify the legal jurisdiction for this document (state, federal, or specific court)
                    </p>
                  </div>
                  
                  <Separator />
                  
                  {/* Caption Rules */}
                  <div className="space-y-2">
                    <Label htmlFor={`${docType}-captionRules`}>Caption Rules</Label>
                    <Textarea
                      id={`${docType}-captionRules`}
                      value={docConfig.captionRules || ""}
                      onChange={(e) => updateDocumentConfig(docType, "captionRules", e.target.value)}
                      placeholder="Enter caption formatting rules (e.g., Court name format, case number format, party names order)..."
                      className="min-h-[100px] resize-y"
                    />
                    <p className="text-xs text-muted-foreground">
                      Define specific rules for formatting the document caption, including court name, case number, and party information
                    </p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </ScrollArea>
    </div>
  )
}

