"use client"

import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { FileUpload } from './file-upload'
import { useCase } from './case-context'

interface UploadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onUploadComplete?: (success: boolean, hasErrors: boolean) => void
  parentFolderId?: string | null
  uploadMode?: 'files' | 'folder'
}

export function UploadDialog({ open, onOpenChange, onUploadComplete, parentFolderId, uploadMode = 'files' }: UploadDialogProps) {
  const { selectedCase } = useCase()
  const [hasErrors, setHasErrors] = useState(false)

  const handleUploadComplete = (success: boolean, hasUploadErrors: boolean) => {
    console.log('UploadDialog: handleUploadComplete called with:', { success, hasUploadErrors })
    
    // Call the parent callback if provided
    if (onUploadComplete) {
      onUploadComplete(success, hasUploadErrors)
    }
    
    // Only close dialog automatically if ALL uploads were successful
    if (success && !hasUploadErrors) {
      console.log('UploadDialog: All uploads successful, closing dialog in 3 seconds')
      setHasErrors(false)
      // Close dialog after successful upload with a delay to ensure refresh
      setTimeout(() => {
        onOpenChange(false)
      }, 3000)
    } else if (hasUploadErrors) {
      console.log('UploadDialog: Upload errors detected, keeping dialog open')
      // Keep dialog open if there are errors so user can see what went wrong
      setHasErrors(true)
    }
  }

  const handleClose = () => {
    setHasErrors(false)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="w-fit max-w-[90vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl font-semibold">
              {uploadMode === 'folder' ? 'Upload Folder' : 'Upload Files'}
            </DialogTitle>
          </div>
          {selectedCase && (
            <p className="text-sm text-muted-foreground">
              Uploading to case: <span className="font-medium">{selectedCase.name}</span>
            </p>
          )}
          {hasErrors && (
            <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-md">
              <p className="text-sm text-amber-800">
                ⚠️ Some uploads failed. The dialog will stay open so you can see what went wrong and retry failed uploads.
              </p>
            </div>
          )}
        </DialogHeader>
        
        <div className="py-4">
          <FileUpload onUploadComplete={handleUploadComplete} parentFolderId={parentFolderId} uploadMode={uploadMode} />
        </div>
      
        
      </DialogContent>
    </Dialog>
  )
}
