'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { ChatMessage, ChatAttachment } from './chat-interface'
import { useCase } from './case-context'
import { deleteChat } from '@/lib/chat-store'
import { useRequestRefresh } from '@/hooks/use-request-refresh'
import { toast } from 'sonner'
import { ErrorStreamEvent } from '@/lib/types/sse-events'
import { ACCEPTABLE_FILE_TYPES_LABEL, filterAcceptableFiles } from '@/lib/acceptable-file-types'

interface ChatContextType {
  messages: ChatMessage[]
  isLoading: boolean
  isHistoryLoading: boolean // New state for history loading
  sessionId: string | null // Current session ID
  statusEvents: Array<{
    stage: 'start' | 'success' | 'error'
    label: string
    message: string
    timestamp?: string
    args?: unknown
    resultSummary?: string
    error?: string
  }>
  // Enhanced SSE event states
  sessionState: {
    session_id?: string
    input_type?: string
    available_channels?: string[]
    current_phase?: string
    tool_executions: Map<string, any>
    agent_nodes: Map<string, any>
    errors: ErrorStreamEvent[]
  }
  sendMessage: (content: string, attachments?: File[]) => Promise<void>
  clearChat: () => Promise<void>
  downloadTranscript: () => void
  addMessage: (message: ChatMessage) => void
  updateLastMessage: (updater: (message: ChatMessage) => ChatMessage) => void
  updateMessageById: (messageId: string, updater: (message: ChatMessage) => ChatMessage) => void
  loadMessagesHistory: () => Promise<void>
  startNewSession: () => void // Function to start a new conversation session
}

const ChatContext = createContext<ChatContextType | undefined>(undefined)

export function useChat() {
  const context = useContext(ChatContext)
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider')
  }
  return context
}

interface ChatProviderProps {
  children: React.ReactNode
}

interface APIMessage {
  id: string
  role: 'user' | 'assistant'
  content?: string | Array<{ type: string; text?: string }>
  parts?: Array<{ 
    type: string; 
    text?: string; 
    url?: string; 
    mediaType?: string; 
    name?: string; 
  }>
  attachments?: Array<{ id: string; name: string; type: string; url?: string; mimeType?: string; size?: number }>
  timestamp?: string | number
  thoughts?: string
}

export function ChatProvider({ children }: ChatProviderProps) {
  const { selectedCase } = useCase()
  const { triggerRefresh } = useRequestRefresh()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isHistoryLoading, setIsHistoryLoading] = useState(false) // New state for history loading
  const [sessionId, setSessionId] = useState<string | null>(null) // Current session ID
  const [statusEvents, setStatusEvents] = useState<Array<{ stage: 'start' | 'success' | 'error'; label: string; message: string; timestamp?: string; args?: unknown; resultSummary?: string; error?: string }>>([])
  // Enhanced SSE event states
  const [sessionState, setSessionState] = useState({
    session_id: undefined as string | undefined,
    input_type: undefined as string | undefined,
    available_channels: undefined as string[] | undefined,
    current_phase: undefined as string | undefined,
    tool_executions: new Map<string, any>(),
    agent_nodes: new Map<string, any>(),
    errors: [] as ErrorStreamEvent[]
  })
  const abortControllerRef = useRef<AbortController | null>(null)
  const smoothStreamerRef = useRef<any>(null)
  const sseHandlerRef = useRef<any>(null)

  const loadMessagesHistory = useCallback(async () => {
    const currentCaseId = selectedCase?.id
    if (!currentCaseId) return
    try {
      setIsHistoryLoading(true)
      // Chat history is provided by the Assistant module (sidebar: Assistant). Local-only here.
      setMessages([])
    } finally {
      setIsHistoryLoading(false)
    }
  }, [selectedCase?.id])

  // Load chat history when case changes
  useEffect(() => {
    if (selectedCase?.id) {
      loadMessagesHistory()
    }
  }, [selectedCase?.id, loadMessagesHistory])

  const addMessage = (message: ChatMessage) => {
    setMessages(prev => {
      // Check for duplicates by content and role
      const duplicateByContent = ((m: ChatMessage) => 
          m.role === 'user' && 
        m.content === message.content
        )
      
      if (prev.some(duplicateByContent)) {
        console.log('Duplicate message detected, skipping:', message.content)
          return prev
      }
      
      return [...prev, message]
    })
  }

  const updateLastMessage = useCallback((updater: (message: ChatMessage) => ChatMessage) => {
    setMessages(prev => {
      if (prev.length === 0) return prev
      const lastIndex = prev.length - 1
      const updated = [...prev]
      updated[lastIndex] = updater(updated[lastIndex])
      return updated
    })
  }, [])

  const updateMessageById = useCallback((messageId: string, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages(prev => prev.map((msg: ChatMessage) => msg.id === messageId ? updater(msg) : msg))
  }, [])

  const clearChat = useCallback(async () => {
    toast.promise(async () => {
      if (selectedCase?.id) {
        // Clear local chat store
        await deleteChat(selectedCase.id)
        
      } else {
        toast.error('No case selected')
        return
      }

      setMessages([])
      setStatusEvents([])
      setSessionState({
        session_id: undefined,
        input_type: undefined,
        available_channels: undefined,
        current_phase: undefined,
        tool_executions: new Map(),
        agent_nodes: new Map(),
        errors: []
      })
      // Reset session ID to force new session
      setSessionId(null)
      
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
      if (smoothStreamerRef.current) {
        smoothStreamerRef.current.stop()
        smoothStreamerRef.current = null
      }

      setIsLoading(false)
    }, {
      loading: 'Clearing chat and AI memory...',
      success: 'Chat and AI memory cleared',
      error: 'Failed to clear chat',
    })
  }, [selectedCase?.id])

  const startNewSession = useCallback(() => {
    // Generate new session ID
    const newSessionId = `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    setSessionId(newSessionId)
    setMessages([])
    setStatusEvents([])
    setSessionState({
      session_id: undefined,
      input_type: undefined,
      available_channels: undefined,
      current_phase: undefined,
      tool_executions: new Map(),
      agent_nodes: new Map(),
      errors: []
    })
    console.log('New session started:', newSessionId)
  }, [])

  const downloadTranscript = useCallback(() => {
    if (messages.length === 0) {
      toast.error('No messages to download')
        return
      }

    const transcript = messages.map(msg => {
      const timestamp = msg.timestamp.toLocaleString()
      const role = msg.role === 'user' ? 'User' : 'Assistant'
      return `[${timestamp}] ${role}: ${msg.content}`
    }).join('\n\n')

    const blob = new Blob([transcript], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `chat-transcript-${new Date().toISOString().split('T')[0]}.txt`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [messages])

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const processAttachments = async (attachments: File[]): Promise<ChatAttachment[]> => {
    if (attachments.length === 0) return []

    const readAsDataURL = (file: File) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })

    const mapMimeToType = (mime: string): 'audio' | 'code' | 'video' | 'image' | 'document' | 'file' | 'csv' | 'pdf' | 'spreadsheet' => {
      if (!mime) return 'file'
      if (mime.startsWith('image/')) return 'image'
      if (mime.startsWith('audio/')) return 'audio'
      if (mime.startsWith('video/')) return 'video'
      if (mime.includes('pdf')) return 'pdf'
      if (mime.includes('csv')) return 'csv'
      if (mime.includes('spreadsheet') || mime.includes('excel')) return 'spreadsheet'
      if (mime.includes('json') || mime.includes('text') || mime.includes('plain') || mime.includes('document')) return 'document'
      return 'file'
    }

    const processedAttachments: ChatAttachment[] = []
    
    for (const file of attachments) {
      try {
        const dataUrl = await readAsDataURL(file)
        processedAttachments.push({
          id: `attachment-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          type: mapMimeToType(file.type),
          size: file.size,
          url: dataUrl,
          mimeType: file.type,
        })
      } catch (error) {
        console.error('Error processing attachment:', file.name, error)
        // Add as text description if processing fails
        processedAttachments.push({
          id: `attachment-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          type: 'document',
          size: file.size,
          url: `[File: ${file.name} (${file.type}, ${formatFileSize(file.size)}) - Processing error]`,
          mimeType: 'text/plain',
        })
      }
    }

    return processedAttachments
  }

  const sendMessage = useCallback(async (content: string, attachments: File[] = []) => {
    if (!content.trim() && attachments.length === 0) return
    
    // Require a case to be selected before sending messages
    if (!selectedCase) {
      console.log('No case selected, cannot send message')
      return
    }
    
    const currentCaseId = selectedCase.id

    // Cancel any ongoing request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }

    // Stop any smooth streaming
    if (smoothStreamerRef.current) {
      smoothStreamerRef.current.stop()
      smoothStreamerRef.current = null
    }

    const { accepted: acceptableAttachments, rejected } = filterAcceptableFiles(attachments)
    if (rejected.length > 0) {
      toast.warning(`${rejected.length} attachment(s) skipped (unsupported type). ${ACCEPTABLE_FILE_TYPES_LABEL}`)
    }

    // Process attachments
    const processedAttachments = await processAttachments(acceptableAttachments)

    // Create a user message with unique ID
    const userMessage: ChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      role: 'user',
      content,
      timestamp: new Date(),
      attachments: processedAttachments,
    }

    // Add user message
    addMessage(userMessage)

    // AI chat is provided by the Assistant module (sidebar: Assistant). Reply inline for this context.
    const assistantReply: ChatMessage = {
      id: `assistant-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      role: 'assistant',
      content: 'Use the Assistant from the sidebar for AI chat.',
      timestamp: new Date(),
      isStreaming: false,
      thoughts: '',
    }
    addMessage(assistantReply)
    setIsLoading(false)
    triggerRefresh()
  }, [addMessage, selectedCase, triggerRefresh])

  const value: ChatContextType = {
    messages,
    isLoading,
    isHistoryLoading,
    sessionId,
    statusEvents,
    sessionState,
    sendMessage,
    clearChat,
    downloadTranscript,
    addMessage,
    updateLastMessage,
    updateMessageById,
    loadMessagesHistory,
    startNewSession,
  }

  return (
    <ChatContext.Provider value={value}>
      {children}
    </ChatContext.Provider>
  )
}
