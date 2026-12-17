'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  FolderOpen,
  Upload,
  RefreshCw,
  SendHorizontalIcon,
  Lightbulb,
} from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useCase } from './case-context'
import { dataHelpers, pb } from '@/lib/pocketbase'
import { withFileToken } from '@/lib/pb-files'
import { toast } from 'sonner'
import {
  ACCEPTABLE_FILE_ACCEPT,
  ACCEPTABLE_FILE_TYPES_LABEL,
  filterAcceptableFiles,
  isAcceptableMimeType,
} from '@/lib/acceptable-file-types'
interface VaultFile {
  id: string
  name: string
  file: string | { url?: string; filename?: string }
  fileType: string
  fileSize: number
  caseId: string
  uploadedBy: string
  created: string
}

interface ChatInputProps {
  onSendMessage?: (message: string, attachments?: File[]) => void
  disabled?: boolean
  isHistoryLoading?: boolean // New prop for history loading state
  className?: string
  // Suggestions props
  suggestionsEnabled?: boolean
  onSuggestionsToggle?: (enabled: boolean) => void
}

export function ChatInput({ 
  onSendMessage, 
  disabled = false, 
  isHistoryLoading = false, 
  className,
  suggestionsEnabled = false,
  onSuggestionsToggle
}: ChatInputProps) {
  const { selectedCase } = useCase()
  const [message, setMessage] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const [vaultFiles, setVaultFiles] = useState<VaultFile[]>([])
  const [loadingVaultFiles, setLoadingVaultFiles] = useState(false)
  const [attachDialogOpen, setAttachDialogOpen] = useState(false)
  const [selectedVaultFiles, setSelectedVaultFiles] = useState<Set<string>>(new Set())
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)

  const fetchVaultFiles = useCallback(async () => {
    if (!selectedCase) {
      console.log('🔧 fetchVaultFiles: No selected case')
      return
    }

    console.log('🔧 fetchVaultFiles: Fetching for case:', selectedCase.id, selectedCase.name)
    setLoadingVaultFiles(true)
    try {
      const response = await dataHelpers.fetchCollectionData("documents", {
        sort: "-created",
        filter: `caseId="${selectedCase.id}"`,
      })

      if (response.success && response.records) {
        console.log('🔧 fetchVaultFiles: Successfully fetched', response.records.length, 'files')
        setVaultFiles(response.records as VaultFile[])
      } else {
        console.log('🔧 fetchVaultFiles: No records returned')
        setVaultFiles([])
      }
    } catch (error) {
      console.error('Failed to fetch vault files:', error)
      toast.error('Failed to load vault files')
      setVaultFiles([])
    } finally {
      setLoadingVaultFiles(false)
    }
  }, [selectedCase])

  // Fetch vault files when case changes
  useEffect(() => {
    if (selectedCase) {
      fetchVaultFiles()
    } else {
      setVaultFiles([])
    }
  }, [selectedCase, fetchVaultFiles])

  const handleSend = () => {
    if (message.trim() || attachments.length > 0) {
      onSendMessage?.(message.trim(), attachments)
      setMessage('')
      setAttachments([])
    }
  }

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleFileSelect = (files: FileList | null) => {
    if (files) {
      const newFiles = Array.from(files)
      const { accepted: acceptableFiles, rejected } = filterAcceptableFiles(newFiles)
      if (rejected.length > 0) {
        toast.warning(`${rejected.length} file(s) skipped (unsupported type). ${ACCEPTABLE_FILE_TYPES_LABEL}`)
      }
      if (acceptableFiles.length === 0) return

      const currentCount = attachments.length
      const availableSlots = 10 - currentCount

      if (availableSlots <= 0) {
        toast.error('Maximum 10 attachments allowed')
        return
      }

      const filesToAdd = acceptableFiles.slice(0, availableSlots)
      setAttachments(prev => [...prev, ...filesToAdd])

      if (acceptableFiles.length > availableSlots) {
        toast.warning(`Only ${availableSlots} files added. Maximum 10 attachments allowed.`)
      }
    }
  }

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index))
  }

  const getFileIcon = (file: File) => {
    if (file.type.startsWith('image/')) {
      return <ImageIcon className="h-3 w-3" />
    } else if (file.type.includes('text') || file.type.includes('pdf') || file.type.includes('document')) {
      return <FileText className="h-3 w-3" />
    }
    return <Paperclip className="h-3 w-3" />
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const handleVaultFileSelect = async (vaultFile: VaultFile) => {
    try {
      if (!isAcceptableMimeType(vaultFile.fileType || '')) {
        toast.error(`File type not supported. ${ACCEPTABLE_FILE_TYPES_LABEL}`)
        return
      }
      // Check attachment limit
      if (attachments.length >= 10) {
        toast.error('Maximum 10 attachments allowed')
        return
      }

      // Construct the file URL based on the vault file structure
      let fileUrl = ""
      if (vaultFile.file) {
        if (typeof vaultFile.file === 'string') {
          // If file is a string, construct the URL
          fileUrl = (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com') + "/api/files/documents/" + vaultFile.id + "/" + vaultFile.file
        } else if (vaultFile.file.url) {
          // If file is an object with url property
          fileUrl = vaultFile.file.url
        } else if (vaultFile.file.filename) {
          // If file is an object with filename property
          fileUrl = (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com') + "/api/files/documents/" + vaultFile.id + "/" + vaultFile.file.filename
        }
      }

      if (!fileUrl) {
        throw new Error('Could not construct file URL')
      }

      // Download the file from vault and add it to attachments
      const response = await fetch(await withFileToken(fileUrl))
      const blob = await response.blob()
      const file = new File([blob], vaultFile.name, { type: vaultFile.fileType })

      setAttachments(prev => [...prev, file])
      setAttachDialogOpen(false)
      toast.success(`Added ${vaultFile.name} to attachments`)
    } catch (error) {
      console.error('Failed to add vault file:', error)
      toast.error('Failed to add file from vault')
    }
  }

  const handleVaultFileToggle = (vaultFileId: string) => {
    setSelectedVaultFiles(prev => {
      const newSet = new Set(prev)
      if (newSet.has(vaultFileId)) {
        newSet.delete(vaultFileId)
      } else {
        newSet.add(vaultFileId)
      }
      return newSet
    })
  }

  const handleAttachSelectedVaultFiles = async () => {
    const selectedFiles = vaultFiles.filter(vf => selectedVaultFiles.has(vf.id))
    const availableSlots = 10 - attachments.length

    if (selectedFiles.length === 0) {
      toast.error('No files selected')
      return
    }

    if (availableSlots <= 0) {
      toast.error('Maximum 10 attachments allowed')
      return
    }

    const filesToAdd = selectedFiles
      .filter((vf) => isAcceptableMimeType(vf.fileType || ''))
      .slice(0, availableSlots)
    const skipped = selectedFiles.length - filesToAdd.length
    if (skipped > 0) {
      toast.warning(`${skipped} file(s) skipped (unsupported type). ${ACCEPTABLE_FILE_TYPES_LABEL}`)
    }
    if (filesToAdd.length === 0) return

    try {
      for (const vaultFile of filesToAdd) {
        // Construct the file URL
        let fileUrl = ""
        if (vaultFile.file) {
          if (typeof vaultFile.file === 'string') {
            fileUrl = (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com') + "/api/files/documents/" + vaultFile.id + "/" + vaultFile.file
          } else if (vaultFile.file.url) {
            fileUrl = vaultFile.file.url
          } else if (vaultFile.file.filename) {
            fileUrl = (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com') + "/api/files/documents/" + vaultFile.id + "/" + vaultFile.file.filename
          }
        }

        if (!fileUrl) {
          console.error('Could not construct file URL for:', vaultFile.name)
          continue
        }

        // Download and add file
        const response = await fetch(await withFileToken(fileUrl))
        const blob = await response.blob()
        const file = new File([blob], vaultFile.name, { type: vaultFile.fileType })

        setAttachments(prev => [...prev, file])
      }

      // Clear selection and close dialog
      setSelectedVaultFiles(new Set())
      setAttachDialogOpen(false)

      if (selectedFiles.length > availableSlots) {
        toast.warning(`Only ${availableSlots} files added. Maximum 10 attachments allowed.`)
      } else {
        toast.success(`Added ${filesToAdd.length} files to attachments`)
      }
    } catch (error) {
      console.error('Failed to add selected vault files:', error)
      toast.error('Failed to add some files from vault')
    }
  }

  const clearVaultSelection = () => {
    setSelectedVaultFiles(new Set())
  }

  const handleNewFileUpload = async (files: FileList | null) => {
    if (!files || !selectedCase) return

    const newFiles = Array.from(files)
    const { accepted: acceptableFiles, rejected } = filterAcceptableFiles(newFiles)
    if (rejected.length > 0) {
      toast.warning(`${rejected.length} file(s) skipped (unsupported type). ${ACCEPTABLE_FILE_TYPES_LABEL}`)
    }
    if (acceptableFiles.length === 0) return

    const currentCount = attachments.length
    const availableSlots = 10 - currentCount

    if (availableSlots <= 0) {
      toast.error('Maximum 10 attachments allowed')
      return
    }

    const filesToAdd = acceptableFiles.slice(0, availableSlots)

    // Add files to attachments immediately
    setAttachments(prev => [...prev, ...filesToAdd])

    // Upload files to vault in background
    try {
      for (const file of filesToAdd) {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('name', file.name)
        formData.append('caseId', selectedCase.id)
        formData.append('uploadedBy', pb.authStore.model?.id || '')
        formData.append('fileType', file.type || 'application/octet-stream')
        formData.append('fileSize', file.size.toString())

        // Upload to vault using PocketBase
        await pb.collection('documents').create(formData)
      }

      // Refresh vault files after upload
      await fetchVaultFiles()

      if (acceptableFiles.length > availableSlots) {
        toast.warning(`Only ${availableSlots} files added and uploaded. Maximum 10 attachments allowed.`)
      } else {
        toast.success('Files added and uploaded to vault successfully')
      }
    } catch (error) {
      console.error('Failed to upload files to vault:', error)
      toast.error('Files added but failed to upload to vault')
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      {/* Attachments Preview - More compact */}
      {/* {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((file, index) => (
            <div
              key={index}
              className="flex items-center gap-1.5 bg-accent/50 rounded-full px-2.5 py-1.5 text-xs border border-border"
            >
              {getFileIcon(file)}
              <span className="truncate max-w-[120px] font-medium text-xs">{file.name}</span>
              <span className="text-muted-foreground text-xs">
                {formatFileSize(file.size)}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removeAttachment(index)}
                className="h-4 w-4 p-0 hover:bg-accent rounded-full"
              >
                <X className="h-2.5 w-2.5" />
              </Button>
            </div>
          ))}
        </div>
      )} */}

      {/* Chat Input Bar - 2-row design */}
      <div className="relative bg-background border border-border rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 max-w-5xl mx-auto">
        {/* Loading indicator for chat history */}
        {isHistoryLoading && (
          <div className="absolute inset-0 bg-background/80 backdrop-blur-sm rounded-2xl flex items-center justify-center z-10">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Loading chat history...
            </div>
          </div>
        )}

        {/* Attachments Preview - More compact */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 p-2">
            <div className="w-full flex items-center justify-between mb-2">
              <span className="text-xs text-muted-foreground">
                Attachments ({attachments.length}/10)
              </span>
              <div className="flex items-center gap-2">
                {(() => {
                  const totalSize = attachments.reduce((sum, file) => sum + file.size, 0)
                  const sizeMB = totalSize / (1024 * 1024)
                  if (sizeMB > 20) {
                    return <span className="text-xs text-red-600 font-medium">Size limit exceeded</span>
                  } else if (sizeMB > 15) {
                    return <span className="text-xs text-amber-600 font-medium">Approaching limit</span>
                  } else {
                    return <span className="text-xs text-muted-foreground">{sizeMB.toFixed(1)}MB / 20MB</span>
                  }
                })()}
                {attachments.length >= 10 && (
                  <span className="text-xs text-amber-600 font-medium">
                    Max Limits
                  </span>
                )}
              </div>
            </div>
            {attachments.map((file, index) => (
              <div
                key={index}
                className="flex items-center gap-1.5 bg-accent/50 rounded-full px-2.5 py-1.5 text-xs border border-border"
              >
                {getFileIcon(file)}
                <span className="truncate max-w-[120px] font-medium text-xs">{file.name}</span>
                <span className="text-muted-foreground text-xs">
                  {formatFileSize(file.size)}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeAttachment(index)}
                  className="h-4 w-4 p-0 hover:bg-accent rounded-full"
                >
                  <X className="h-2.5 w-2.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* First Row - Text Input */}
        <div className="p-3">
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyPress}
            placeholder="Ask your question..."
            disabled={disabled || isHistoryLoading}
            rows={2}
            className="text-sm resize-none min-h-[60px] max-h-[120px] bg-muted border-none placeholder:text-muted-foreground focus:outline-none focus:ring-0 [&>div]:bg-muted [&>div]:p-0 [&>div]:rounded-none [&>div]:shadow-none"
          />
        </div>

        {/* Second Row - Controls */}
        <div className="flex items-center justify-between px-3 pb-3">
          {/* Left side - Upload controls */}
          <div className="flex items-center gap-2">
            
            {/* Attach files dialog */}
            <Dialog open={attachDialogOpen} onOpenChange={(open) => {
              setAttachDialogOpen(open)
              if (!open) {
                clearVaultSelection()
              }
            }}>
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled || isHistoryLoading}
                  className="h-8 p-2 hover:bg-accent/50 rounded-lg transition-colors gap-2"
                  title="Attach files from vault or upload new"
                >
                  <Paperclip className="h-4 w-4" />
                  Attach Files
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[500px] max-h-[600px] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-xl font-semibold">
                    Attach Files
                  </DialogTitle>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>Current attachments: {attachments.length}/10</span>
                    {attachments.length >= 10 && (
                      <span className="text-amber-600 font-medium">
                        Maximum limit reached
                      </span>
                    )}
                  </div>
                </DialogHeader>

                <div className="space-y-4">
                  {/* Upload new files section */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Upload className="h-4 w-4" />
                      <h3 className="font-medium">Upload New Files</h3>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => uploadInputRef.current?.click()}
                      disabled={attachments.length >= 10 || isHistoryLoading}
                      className="w-full"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Choose Files
                    </Button>
                    {attachments.length >= 10 && (
                      <p className="text-xs text-amber-600 text-center">
                        Maximum 10 attachments reached
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground text-center">
                      Total size limit: 20MB
                    </p>
                    <input
                      ref={uploadInputRef}
                      type="file"
                      multiple
                      onChange={(e) => handleNewFileUpload(e.target.files)}
                      className="hidden"
                      accept={ACCEPTABLE_FILE_ACCEPT}
                    />
                  </div>

                  <div className="border-t pt-4">
                    {/* Vault files section */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FolderOpen className="h-4 w-4" />
                          <h3 className="font-medium">Files in Vault</h3>
                          {selectedCase && (
                            <span className="text-sm text-muted-foreground">
                              (Case: {selectedCase.name})
                            </span>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={fetchVaultFiles}
                          disabled={loadingVaultFiles}
                          className="h-6 w-6 p-0"
                          title="Refresh vault files"
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingVaultFiles ? 'animate-spin' : ''}`} />
                        </Button>
                      </div>

                      {/* Multi-select controls */}
                      {vaultFiles.length > 0 && (
                        <div className="flex items-center gap-2 pb-2 border-b">
                          <Checkbox
                            checked={selectedVaultFiles.size === vaultFiles.length && vaultFiles.length > 0}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedVaultFiles(new Set(vaultFiles.map(vf => vf.id)))
                              } else {
                                setSelectedVaultFiles(new Set())
                              }
                            }}
                            disabled={attachments.length >= 10}
                          />
                          <span className="text-sm text-muted-foreground">
                            Select All ({selectedVaultFiles.size}/{vaultFiles.length})
                          </span>
                          {selectedVaultFiles.size > 0 && (
                            <div className="flex items-center gap-2 ml-auto">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={clearVaultSelection}
                                className="h-6 px-2 text-xs"
                              >
                                Clear
                              </Button>
                              <Button
                                variant="default"
                                size="sm"
                                onClick={handleAttachSelectedVaultFiles}
                                disabled={attachments.length >= 10}
                                className="h-6 px-2 text-xs"
                              >
                                Attach Selected ({selectedVaultFiles.size})
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                      {loadingVaultFiles ? (
                        <div className="text-center py-4 text-muted-foreground">
                          Loading vault files...
                        </div>
                      ) : vaultFiles.length === 0 ? (
                        <div className="text-center py-4 text-muted-foreground">
                          No files in vault for this case
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {vaultFiles.map((vaultFile) => (
                            <div
                              key={vaultFile.id}
                              className={`flex items-center gap-2 p-2 border rounded-lg ${attachments.length >= 10
                                ? 'opacity-50'
                                : 'hover:bg-accent/50'
                                }`}
                            >
                              <Checkbox
                                checked={selectedVaultFiles.has(vaultFile.id)}
                                onCheckedChange={() => handleVaultFileToggle(vaultFile.id)}
                                disabled={attachments.length >= 10}
                              />
                              <div
                                className={`flex items-center gap-2 flex-1 ${attachments.length >= 10
                                  ? 'cursor-not-allowed'
                                  : 'cursor-pointer'
                                  }`}
                                onClick={() => attachments.length < 10 && handleVaultFileSelect(vaultFile)}
                              >
                                {vaultFile.fileType.startsWith('image/') ? (
                                  <ImageIcon className="h-4 w-4" />
                                ) : (
                                  <FileText className="h-4 w-4" />
                                )}
                                <span className="text-sm font-medium truncate max-w-[200px]">
                                  {vaultFile.name}
                                </span>
                              </div>
                              <span className="text-xs text-muted-foreground">
                                {formatFileSize(vaultFile.fileSize)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </DialogContent>
            </Dialog>


            {/* Suggestions Toggle */}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Toggle
                    pressed={suggestionsEnabled}
                    onPressedChange={onSuggestionsToggle}
                    disabled={disabled || isHistoryLoading}
                    aria-label="Suggestions"
                    className="h-8 px-2 gap-1 data-[state=on]:bg-transparent"
                    title="Enable AI-generated follow-up questions"
                    variant="outline"
                  >
                    <Lightbulb className={`h-4 w-4 ${suggestionsEnabled ? 'fill-blue-500 stroke-blue-500' : 'fill-none stroke-gray-400'}`} />
                    <span className="text-xs">Suggestions</span>
                  </Toggle>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Enable AI-generated follow-up questions after responses</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>



          </div>

          {/* Right side - Send button */}
          <div className="flex items-center gap-2">
            {/* Send button */}
            <Button
              onClick={handleSend}
              disabled={disabled || (!message.trim() && attachments.length === 0) || isHistoryLoading}
              className="p-0 bg-secondary hover:bg-secondary/90 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="Send message"
            >
              <SendHorizontalIcon className="h-4 w-4 text-secondary-foreground" />
            </Button>
          </div>
        </div>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => handleFileSelect(e.target.files)}
        className="hidden"
        accept=".pdf"
      />

      <input
        ref={imageInputRef}
        type="file"
        multiple
        onChange={(e) => handleFileSelect(e.target.files)}
        className="hidden"
        accept="image/*"
      />
    </div>
  )
}
