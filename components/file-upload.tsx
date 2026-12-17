"use client"

import React, { useState, useCallback, useRef } from 'react'
import { useDropzone } from 'react-dropzone'
import { UploadIcon, XIcon, CheckIcon, AlertCircleIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase'
import { useCase } from '@/components/case-context'

interface UploadFile {
  id: string
  file: File
  progress: number
  status: 'uploading' | 'success' | 'error'
  error?: string
  retryable?: boolean
  relativePath?: string // For folder uploads
}

interface FileUploadProps {
  onUploadComplete?: (success: boolean, hasErrors: boolean) => void
  parentFolderId?: string | null
  uploadMode?: 'files' | 'folder'
}

export function FileUpload({ onUploadComplete, parentFolderId, uploadMode = 'files' }: FileUploadProps) {
  const { selectedCase } = useCase()
  const [uploadFiles, setUploadFiles] = useState<UploadFile[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)

  // Helper function to parse folder path from file path
  const parseFolderPath = useCallback((filePath: string): string[] => {
    // Remove leading/trailing slashes and split
    const parts = filePath.split('/').filter(part => part.length > 0)
    // Remove the filename (last part)
    return parts.slice(0, -1)
  }, [])

  // Helper function to get or create folder, returning folder ID
  const getOrCreateFolder = useCallback(async (
    folderPath: string[],
    baseParentId: string | null,
    folderCache: Map<string, string>
  ): Promise<string | null> => {
    if (folderPath.length === 0) {
      return baseParentId
    }

    // Build cache key from path
    const cacheKey = `${baseParentId || 'root'}/${folderPath.join('/')}`
    if (folderCache.has(cacheKey)) {
      return folderCache.get(cacheKey) || null
    }

    let currentParentId = baseParentId || ''
    let fullPath = ''

    for (const folderName of folderPath) {
      fullPath = fullPath ? `${fullPath}/${folderName}` : folderName
      const folderCacheKey = `${currentParentId || 'root'}/${fullPath}`

      // Check cache first
      if (folderCache.has(folderCacheKey)) {
        currentParentId = folderCache.get(folderCacheKey) || ''
        continue
      }

      // Check if folder already exists in database
      try {
        let filter = `caseId="${selectedCase!.id}" && name="${folderName}" && fileType="folder"`
        if (currentParentId) {
          filter += ` && parent="${currentParentId}"`
        } else {
          filter += ` && (parent="" || parent=null)`
        }

        const existingFolders = await pb.collection('documents').getFullList({
          filter,
          $autoCancel: false,
        })

        if (existingFolders.length > 0) {
          const folderId = existingFolders[0].id
          folderCache.set(folderCacheKey, folderId)
          currentParentId = folderId
          continue
        }
      } catch (error) {
        console.error('Error checking for existing folder:', error)
      }

      // Create folder if it doesn't exist
      try {
        const folderData = new FormData()
        folderData.append('name', folderName)
        folderData.append('caseId', selectedCase!.id)
        folderData.append('uploadedBy', pb.authStore.model?.id || '')
        folderData.append('fileType', 'folder')
        folderData.append('fileSize', '0')
        folderData.append('category', 'Folder')
        folderData.append('parent', currentParentId || '')

        const newFolder = await pb.collection('documents').create(folderData)
        const folderId = newFolder.id
        folderCache.set(folderCacheKey, folderId)
        currentParentId = folderId
      } catch (error) {
        console.error(`Failed to create folder ${folderName}:`, error)
        throw new Error(`Failed to create folder: ${folderName}`)
      }
    }

    return currentParentId
  }, [selectedCase])

  const handleUpload = useCallback(async (files: UploadFile[]) => {
    if (!selectedCase || !pb.authStore.isValid) {
      toast.error('Please select a case and ensure you are logged in')
      return
    }

    if (!pb.authStore.model?.id) {
      toast.error('User authentication error. Please log in again.')
      return
    }

    setIsUploading(true)
    
    // Track upload results during processing
    let successCount = 0
    let errorCount = 0

    // For folder uploads, maintain a cache of created folders
    const folderCache = new Map<string, string>()

    // If folder upload mode, first create all necessary folders
    if (uploadMode === 'folder') {
      try {
        // Group files by their folder paths
        const folderPaths = new Set<string>()
        for (const uploadFile of files) {
          if (uploadFile.relativePath) {
            const folderPath = parseFolderPath(uploadFile.relativePath)
            if (folderPath.length > 0) {
              folderPaths.add(folderPath.join('/'))
            }
          }
        }

        // Create folders in order (parent folders first)
        const sortedPaths = Array.from(folderPaths).sort((a, b) => {
          const depthA = a.split('/').length
          const depthB = b.split('/').length
          return depthA - depthB
        })

        for (const pathStr of sortedPaths) {
          const pathParts = pathStr.split('/')
          await getOrCreateFolder(pathParts, parentFolderId ?? null, folderCache)
        }
      } catch (error) {
        console.error('Failed to create folders:', error)
        toast.error('Failed to create folder structure')
        setIsUploading(false)
        return
      }
    }

    for (const uploadFile of files) {
      try {
        // Check if session is still valid before each upload
        if (!pb.authStore.isValid || !pb.authStore.model?.id) {
          // Try to refresh the session
          try {
            await pb.collection('users').authRefresh()
            if (!pb.authStore.isValid || !pb.authStore.model?.id) {
              toast.error('Session expired. Please log in again.')
              setIsUploading(false)
              return
            }
          } catch (refreshError) {
            console.error('Failed to refresh session:', refreshError)
            toast.error('Session expired. Please log in again.')
            setIsUploading(false)
            return
          }
        }

        console.log('Uploading file:', {
          name: uploadFile.file.name,
          type: uploadFile.file.type,
          size: uploadFile.file.size,
          caseId: selectedCase.id,
          uploadedBy: pb.authStore.model?.id,
          relativePath: uploadFile.relativePath
        })

        // Determine parent folder ID
        let fileParentId = parentFolderId ?? ''
        
        if (uploadMode === 'folder' && uploadFile.relativePath) {
          // Parse folder path and get/create the parent folder
          const folderPath = parseFolderPath(uploadFile.relativePath)
          if (folderPath.length > 0) {
            fileParentId = await getOrCreateFolder(folderPath, parentFolderId ?? null, folderCache) || ''
          } else {
            fileParentId = parentFolderId ?? ''
          }
        }

        // Create document record with proper file handling
        const formData = new FormData()
        formData.append('file', uploadFile.file)
        formData.append('name', uploadFile.file.name)
        formData.append('caseId', selectedCase.id)
        formData.append('uploadedBy', pb.authStore.model?.id || '')
        formData.append('fileType', uploadFile.file.type || 'application/octet-stream')
        formData.append('fileSize', uploadFile.file.size.toString())
        
        // Always set parent - empty string for root, folder ID if in a folder
        formData.append('parent', fileParentId)
        console.log('Uploading file to folder:', fileParentId || 'root')

        // Simulate progress since onUploadProgress causes CORS issues
        const progressInterval = setInterval(() => {
          setUploadFiles(prev => 
            prev.map(f => 
              f.id === uploadFile.id 
                ? { ...f, progress: Math.min(f.progress + 10, 90) } 
                : f
            )
          )
        }, 200)

        const record = await pb.collection('documents').create(formData)

        // Clear progress interval and set to 100%
        clearInterval(progressInterval)
        setUploadFiles(prev => 
          prev.map(f => 
            f.id === uploadFile.id 
              ? { ...f, progress: 100 } 
              : f
          )
        )

        console.log('Upload successful, record created:', record)

        // Update file status to success
        setUploadFiles(prev => 
          prev.map(f => 
            f.id === uploadFile.id 
              ? { ...f, status: 'success' as const, progress: 100 } 
              : f
          )
        )

        successCount++
        toast.success(`${trimFilename(uploadFile.file.name)} uploaded successfully`)
      } catch (error) {
        console.error('Upload error for file:', uploadFile.file.name, error)
        
        let errorMessage = 'Upload failed'
        if (error instanceof Error) {
          errorMessage = error.message
        } else if (typeof error === 'string') {
          errorMessage = error
        } else if (error && typeof error === 'object' && 'message' in error) {
          errorMessage = (error as { message: string }).message
        }
        
        // Check if it's a network error that might be retryable
        const isRetryableError = errorMessage.includes('network') || 
                                errorMessage.includes('timeout') || 
                                errorMessage.includes('connection') ||
                                errorMessage.includes('fetch')
        
        console.log('Error details:', { 
          fileName: uploadFile.file.name, 
          errorMessage, 
          isRetryableError,
          errorType: error instanceof Error ? error.constructor.name : typeof error
        })
        
        // Update file status to error
        setUploadFiles(prev => 
          prev.map(f => 
            f.id === uploadFile.id 
              ? { 
                  ...f, 
                  status: 'error' as const, 
                  error: errorMessage,
                  retryable: isRetryableError
                } 
              : f
          )
        )

        errorCount++
        console.log('Updated error count:', errorCount)
        
        if (isRetryableError) {
          toast.error(`Failed to upload ${trimFilename(uploadFile.file.name)}: ${errorMessage}. You can retry the upload.`)
        } else {
          toast.error(`Failed to upload ${trimFilename(uploadFile.file.name)}: ${errorMessage}`)
        }
      }
    }

    setIsUploading(false)
    
    // Determine final upload status based on actual results from counters
    const totalFiles = files.length
    const allSuccessful = errorCount === 0 && successCount === totalFiles
    const hasErrors = errorCount > 0
    
    console.log('Upload completion status:', { 
      successCount, 
      errorCount, 
      totalFiles, 
      allSuccessful, 
      hasErrors
    })
    
    // Call completion callback with success status
    if (onUploadComplete) {
      onUploadComplete(allSuccessful, hasErrors)
    }

    // Clear completed uploads after a delay (only if no errors)
    if (!hasErrors) {
      setTimeout(() => {
        setUploadFiles(prev => prev.filter(f => f.status === 'uploading'))
      }, 3000)
    } else if (successCount > 0) {
      // If there are both successes and errors, clear only successful uploads after a delay
      setTimeout(() => {
        setUploadFiles(prev => prev.filter(f => f.status !== 'success'))
      }, 5000)
    }
  }, [selectedCase, onUploadComplete, parentFolderId, uploadMode, parseFolderPath, getOrCreateFolder])

  const onDrop = useCallback((acceptedFiles: File[]) => {
    // For folder mode, don't use dropzone - use folder input instead
    if (uploadMode === 'folder') {
      return
    }

    console.log('onDrop called with files:', acceptedFiles.map(f => ({ name: f.name, type: f.type, size: f.size })))
    
    if (!selectedCase) {
      toast.error('Please select a case first')
      return
    }

    // Validate file sizes
    const maxSize = 50 * 1024 * 1024 // 50MB
    const oversizedFiles = acceptedFiles.filter(file => file.size > maxSize)
    
    if (oversizedFiles.length > 0) {
      toast.error(`${oversizedFiles.length} file(s) exceed the 50MB limit`)
      return
    }

    // Validate files are not empty
    const emptyFiles = acceptedFiles.filter(file => file.size === 0)
    if (emptyFiles.length > 0) {
      toast.error(`${emptyFiles.length} file(s) are empty and cannot be uploaded`)
      return
    }

    const newFiles: UploadFile[] = acceptedFiles.map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      file,
      progress: 0,
      status: 'uploading'
    }))

    console.log('Created new upload files:', newFiles.map(f => ({ id: f.id, name: f.file.name, status: f.status })))
    
    setUploadFiles(prev => [...prev, ...newFiles])
    console.log('Starting upload for files:', newFiles.map(f => f.file.name))
    handleUpload(newFiles)
  }, [selectedCase, handleUpload, uploadMode])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/msword': ['.doc'],
      'text/plain': ['.txt', '.md', '.json', '.xml', '.csv'],
      'image/*': ['.png', '.jpg', '.jpeg', '.webp'],
      'video/*': ['.flv', '.mov', '.mpeg', '.mpegps', '.mpg', '.mp4', '.webm', '.wmv', '.3gpp'],
      'audio/*': ['.aac', '.flac', '.mp3', '.m4a', '.mpeg', '.mpga', '.mp4', '.opus', '.pcm', '.wav', '.webm'],
    },
    maxSize: 50 * 1024 * 1024, // 50MB max file size (matches size checks in onDrop / handleFolderSelect)
    multiple: true
  })

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (files && files.length > 0) {
      const fileArray = Array.from(files)
      onDrop(fileArray)
    }
  }

  const handleFolderSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (!files || files.length === 0) {
      return
    }

    if (!selectedCase) {
      toast.error('Please select a case first')
      return
    }

    // Validate file sizes
    const maxSize = 50 * 1024 * 1024 // 50MB
    const oversizedFiles: File[] = []
    const emptyFiles: File[] = []
    const validFiles: File[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (file.size > maxSize) {
        oversizedFiles.push(file)
      } else if (file.size === 0) {
        emptyFiles.push(file)
      } else {
        validFiles.push(file)
      }
    }

    if (oversizedFiles.length > 0) {
      toast.error(`${oversizedFiles.length} file(s) exceed the 50MB limit`)
    }

    if (emptyFiles.length > 0) {
      toast.error(`${emptyFiles.length} file(s) are empty and cannot be uploaded`)
    }

    if (validFiles.length === 0) {
      return
    }

    // Create upload files with relative paths
    // Note: webkitRelativePath is available on File objects when selected via directory input
    const newFiles: UploadFile[] = Array.from(validFiles).map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      file,
      progress: 0,
      status: 'uploading' as const,
      relativePath: (file as any).webkitRelativePath || file.name
    }))

    console.log('Created new folder upload files:', newFiles.map(f => ({ 
      id: f.id, 
      name: f.file.name, 
      path: f.relativePath,
      status: f.status 
    })))
    
    setUploadFiles(prev => [...prev, ...newFiles])
    console.log('Starting folder upload for files:', newFiles.map(f => f.file.name))
    handleUpload(newFiles)

    // Reset input
    if (folderInputRef.current) {
      folderInputRef.current.value = ''
    }
  }

  const removeFile = (fileId: string) => {
    setUploadFiles(prev => prev.filter(f => f.id !== fileId))
  }

  const retryUpload = (fileId: string) => {
    const file = uploadFiles.find(f => f.id === fileId)
    if (file) {
      setUploadFiles(prev => 
        prev.map(f => 
          f.id === fileId 
            ? { ...f, status: 'uploading' as const, progress: 0, error: undefined, retryable: undefined } 
            : f
        )
      )
      handleUpload([file])
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const trimFilename = (filename: string, maxLength: number = 50) => {
    if (filename.length <= maxLength) return filename
    
    const extension = filename.split('.').pop()
    const nameWithoutExt = filename.substring(0, filename.lastIndexOf('.'))
    
    if (!extension || nameWithoutExt.length <= 3) {
      // If no extension or name is very short, just truncate
      return filename.substring(0, maxLength - 3) + '...'
    }
    
    // Preserve extension and truncate name part
    const maxNameLength = maxLength - extension.length - 4 // 4 for "..." and "."
    if (maxNameLength <= 0) {
      return '...' + extension
    }
    
    return nameWithoutExt.substring(0, maxNameLength) + '...' + extension
  }

  const getFileIcon = (fileName: string) => {
    const ext = fileName.split('.').pop()?.toLowerCase()
    if (['pdf'].includes(ext || '')) return '📄'
    if (['doc', 'docx'].includes(ext || '')) return '📝'
    if (['xls', 'xlsx'].includes(ext || '')) return '📊'
    if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(ext || '')) return '🖼️'
    if (['mp4', 'avi', 'mov', 'wmv', 'mkv', 'webm'].includes(ext || '')) return '🎥'
    if (['mp3', 'wav', 'aac', 'flac', 'ogg'].includes(ext || '')) return '🎵'
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext || '')) return '📦'
    if (['txt', 'md', 'json', 'xml', 'csv'].includes(ext || '')) return '📄'
    return '📁'
  }

  if (!selectedCase) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <UploadIcon className="h-12 w-12 mx-auto mb-4 opacity-50" />
        <p>Please select a case to upload files</p>
      </div>
    )
  }

  return (
    <TooltipProvider>
      <div className="min-w-0 space-y-4">
        {/* Drag & Drop Zone or Folder Upload */}
        {uploadMode === 'folder' ? (
          <div 
            className="border-2 border-dashed rounded-lg p-8 text-center transition-colors border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/25 cursor-pointer"
            onClick={() => folderInputRef.current?.click()}
          >
            <input
              ref={folderInputRef}
              type="file"
              {...({ webkitdirectory: "" } as any)}
              {...({ directory: "" } as any)}
              multiple
              onChange={handleFolderSelect}
              className="hidden"
            />
            
            <UploadIcon className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-medium mb-2">
              Click to Select Folder
            </h3>
            <p className="text-xs text-muted-foreground">
              All files and subfolders will be uploaded with their structure preserved (max 50MB per file)
            </p>
          </div>
        ) : (
          <div
            {...getRootProps()}
            className={`
              border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors
              ${isDragActive 
                ? 'border-primary bg-primary/5' 
                : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/25'
              }
            `}
          >
            <input {...getInputProps()} />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileSelect}
              className="hidden"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.md,.json,.xml,.csv,.png,.jpg,.jpeg,.gif,.bmp,.webp,.mp4,.avi,.mov,.wmv,.mkv,.webm,.mp3,.wav,.aac,.flac,.ogg,.zip,.rar,.7z,.tar,.gz"
            />
            
            <UploadIcon className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-medium mb-2">
              {isDragActive ? 'Drop files here' : 'Drag & drop files here'}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              or{' '}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-primary hover:underline font-medium"
              >
                browse files
              </button>
            </p>
            <p className="text-xs text-muted-foreground">
              Supports PDF, Word (.docx, .doc), images, text files (max 50MB each)
            </p>  
          </div>
        )}

        {/* Upload Progress */}
        {uploadFiles.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-medium">Upload Progress</h4>
              <div className="flex items-center gap-4 text-sm">
                <span className="text-green-600">
                  ✓ {uploadFiles.filter(f => f.status === 'success').length} successful
                </span>
                <span className="text-red-600">
                  ✗ {uploadFiles.filter(f => f.status === 'error').length} failed
                </span>
                <span className="text-blue-600">
                  ⟳ {uploadFiles.filter(f => f.status === 'uploading').length} in progress
                </span>
              </div>
            </div>
            {uploadFiles.map((uploadFile) => (
              <div
                key={uploadFile.id}
                className="min-w-0 space-y-3 overflow-hidden rounded-lg border p-4"
              >
                <div className="flex w-full min-w-0 items-start justify-between gap-2">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <span className="text-2xl flex-shrink-0 mt-0.5">{getFileIcon(uploadFile.file.name)}</span>
                    <div className="flex-1 min-w-0">
                      <p className="w-full whitespace-normal break-all text-sm font-medium leading-5">
                        {uploadFile.file.name}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatFileSize(uploadFile.file.size)}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex shrink-0 items-center gap-2">
                    {uploadFile.status === 'success' && (
                      <CheckIcon className="h-4 w-4 text-green-500" />
                    )}
                    {uploadFile.status === 'error' && (
                      <AlertCircleIcon className="h-4 w-4 text-red-500" />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeFile(uploadFile.id)}
                      className="h-8 w-8 p-0"
                    >
                      <XIcon className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {uploadFile.status === 'uploading' && (
                  <div className="space-y-2">
                    <Progress value={uploadFile.progress} className="h-2" />
                    <p className="text-xs text-muted-foreground text-center">
                      {uploadFile.progress}% uploaded
                    </p>
                  </div>
                )}

                {uploadFile.status === 'error' && (
                  <div className="space-y-2">
                    <p className="text-sm text-red-600">{uploadFile.error}</p>
                    {uploadFile.retryable && (
                      <p className="text-xs text-amber-600">
                        This appears to be a temporary network issue. You can retry the upload.
                      </p>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => retryUpload(uploadFile.id)}
                      className="w-full"
                    >
                      Retry Upload
                    </Button>
                  </div>
                )}

                {uploadFile.status === 'success' && (
                  <div className="text-center">
                    <p className="text-sm text-green-600 font-medium">
                      Upload completed successfully!
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Upload Button */}
        {uploadMode !== 'folder' && (
          <div className="flex justify-end">
            <Button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="w-full sm:w-auto"
            >
              <UploadIcon className="h-4 w-4 mr-2" />
              {isUploading ? 'Uploading...' : 'Select Files'}
            </Button>
          </div>
        )}

        {/* Upload Status */}
        {isUploading && (
          <div className="text-center py-4">
            <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <RefreshCwIcon className="h-4 w-4 animate-spin" />
              Processing uploads... Please wait
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}
