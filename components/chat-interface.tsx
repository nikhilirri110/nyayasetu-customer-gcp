'use client'

import React, { useState, useRef, useEffect } from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import {

  FileText,
  Image as ImageIcon,
  File,
  Download,
  Copy,
  Check,
  Video,
  Music,
  Code,
  SparklesIcon,
  BookOpenIcon,
  GlobeIcon
} from 'lucide-react'
import { useChat } from './chat-context'
import { MarkdownRenderer } from './markdown-renderer'
import { MessageDetailsPanel } from './message-details-panel'

// Import KaTeX CSS for math rendering
import 'katex/dist/katex.min.css'
import { ShimmeringText } from './ui/shadcn-io/shimmering-text'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  attachments?: ChatAttachment[]
  isStreaming?: boolean
  thoughts?: string
  sources?: Source[]
}

export interface Source {
  id: string
  title: string
  url: string
  snippet: string
  domain: string
}

export interface ChatAttachment {
  id: string
  name: string
  type: 'image' | 'document' | 'file' | 'video' | 'audio' | 'code' | 'csv' | 'pdf' | 'spreadsheet'
  url?: string
  size?: number
  mimeType?: string
  content?: string // For code files
  preview?: string // For CSV/spreadsheet preview
}

interface ChatInterfaceProps {
  className?: string
}

export function ChatInterface({ className }: ChatInterfaceProps) {
  const { messages, isLoading, statusEvents } = useChat()
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [selectedSources, setSelectedSources] = useState<Source[]>([])
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false)
  const [showScrollToBottom, setShowScrollToBottom] = useState(false)
  const lastMessageCountRef = useRef(0)
  const isUserScrollingRef = useRef(false)

  // Ephemeral, latest status shown inline near the newest assistant message

  // Check if user is near the bottom of the scroll area
  const isNearBottom = (scrollElement: Element) => {
    const threshold = 100 // pixels from bottom
    return scrollElement.scrollTop + scrollElement.clientHeight >= scrollElement.scrollHeight - threshold
  }

  // Handle scroll events to detect user scrolling
  useEffect(() => {
    const scrollElement = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]')
    if (!scrollElement) return

    const handleScroll = () => {
      const nearBottom = isNearBottom(scrollElement)
      const wasScrolledUp = isUserScrolledUp
      
      // Update scroll state
      setIsUserScrolledUp(!nearBottom)
      setShowScrollToBottom(!nearBottom)
      
      // If user scrolled back to bottom, reset the flag
      if (wasScrolledUp && nearBottom) {
        isUserScrollingRef.current = false
      }
    }

    scrollElement.addEventListener('scroll', handleScroll, { passive: true })
    
    return () => {
      scrollElement.removeEventListener('scroll', handleScroll)
    }
  }, [isUserScrolledUp])

  // Auto-scroll to bottom when new messages arrive (only if user hasn't scrolled up)
  useEffect(() => {
    if (scrollAreaRef.current && !isUserScrolledUp) {
      const scrollElement = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]')
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight
      }
    }
    
    // Update message count for comparison
    lastMessageCountRef.current = messages.length
  }, [messages, isUserScrolledUp])

  // Reset scroll state when user sends a new message (new conversation)
  useEffect(() => {
    if (messages.length > lastMessageCountRef.current) {
      const lastMessage = messages[messages.length - 1]
      if (lastMessage?.role === 'user') {
        setIsUserScrolledUp(false)
        setShowScrollToBottom(false)
        isUserScrollingRef.current = false
      }
    }
  }, [messages])

  // Scroll to bottom function
  const scrollToBottom = () => {
    if (scrollAreaRef.current) {
      const scrollElement = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]')
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight
        setIsUserScrolledUp(false)
        setShowScrollToBottom(false)
        isUserScrollingRef.current = false
      }
    }
  }

  const copyToClipboard = async (text: string, messageId: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedMessageId(messageId)
      setTimeout(() => setCopiedMessageId(null), 2000)
    } catch (err) {
      console.error('Failed to copy text: ', err)
    }
  }


  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  // Note: File attachments are currently included as text descriptions in the message
  // This allows the AI to understand what files were attached without complex file handling

  // const detectFileType = (filename: string, mimeType?: string): ChatAttachment['type'] => {
  //   const extension = filename.toLowerCase().split('.').pop()

  //   if (mimeType?.startsWith('image/')) return 'image'
  //   if (mimeType?.startsWith('video/')) return 'video'
  //   if (mimeType?.startsWith('audio/')) return 'audio'
  //   if (mimeType === 'application/pdf') return 'pdf'

  //   switch (extension) {
  //     case 'jpg':
  //     case 'jpeg':
  //     case 'png':
  //     case 'gif':
  //     case 'webp':
  //     case 'svg':
  //       return 'image'
  //     case 'mp4':
  //       case 'avi':
  //       case 'mov':
  //       case 'wmv':
  //       case 'flv':
  //         return 'video'
  //       case 'mp3':
  //         case 'wav':
  //         case 'flac':
  //         case 'aac':
  //           return 'audio'
  //         case 'pdf':
  //           return 'pdf'
  //         case 'csv':
  //           return 'csv'
  //         case 'xlsx':
  //         case 'xls':
  //           return 'spreadsheet'
  //         case 'doc':
  //         case 'docx':
  //           return 'document'
  //         case 'js':
  //         case 'ts':
  //         case 'jsx':
  //         case 'tsx':
  //         case 'py':
  //         case 'java':
  //         case 'cpp':
  //         case 'c':
  //         case 'html':
  //         case 'css':
  //         case 'json':
  //         case 'xml':
  //           return 'code'
  //         default:
  //           return 'file'
  //       }
  //     }
  //   }

  const getFileIcon = (type: ChatAttachment['type']) => {
    switch (type) {
      case 'image':
        return <ImageIcon className="h-8 w-8 text-green-500" />
      case 'video':
        return <Video className="h-8 w-8 text-blue-500" />
      case 'audio':
        return <Music className="h-8 w-8 text-purple-500" />
      case 'code':
        return <Code className="h-8 w-8 text-orange-500" />
      case 'csv':
        return <FileText className="h-8 w-8 text-green-500" />
      case 'pdf':
        return <FileText className="h-8 w-8 text-red-500" />
      case 'spreadsheet':
        return <FileText className="h-8 w-8 text-green-500" />
      case 'document':
        return <FileText className="h-8 w-8 text-blue-500" />
      default:
        return <File className="h-8 w-8 text-gray-500" />
    }
  }

  const getFileIconSmall = (type: ChatAttachment['type']) => {
    switch (type) {
      case 'image':
        return <ImageIcon className="h-3 w-3 text-green-500" />
      case 'video':
        return <Video className="h-3 w-3 text-blue-500" />
      case 'audio':
        return <Music className="h-3 w-3 text-purple-500" />
      case 'code':
        return <Code className="h-3 w-3 text-orange-500" />
      case 'csv':
        return <FileText className="h-3 w-3 text-green-500" />
      case 'pdf':
        return <FileText className="h-3 w-3 text-red-500" />
      case 'spreadsheet':
        return <FileText className="h-3 w-3 text-green-500" />
      case 'document':
        return <FileText className="h-3 w-3 text-blue-500" />
      default:
        return <File className="h-3 w-3 text-gray-500" />
    }
  }

  const renderAttachment = (attachment: ChatAttachment) => {
    switch (attachment.type) {
      case 'image':
        return (
          <div className="relative group max-w-md">
            {attachment.url && (
              <Image
                src={attachment.url}
                alt={attachment.name}
                width={400}
                height={300}
                className="max-w-full h-auto rounded-lg border border-border shadow-sm"
              />
            )}
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg flex items-center justify-center">
              <Button variant="ghost" size="sm" className="text-white hover:bg-white/20">
                <Download className="h-4 w-4 mr-2" />
                Download
              </Button>
            </div>
            <div className="absolute top-2 left-2 bg-black/70 text-white px-2 py-1 rounded text-xs flex items-center gap-1">
              {getFileIconSmall('image')}
              Image
            </div>
          </div>
        )

      case 'video':
        return (
          <div className="relative group max-w-md">
            {attachment.url && (
              <video
                src={attachment.url}
                controls
                className="max-w-full h-auto rounded-lg border border-border shadow-sm"
                preload="metadata"
              />
            )}
            <div className="absolute top-2 right-2 bg-black/70 text-white px-2 py-1 rounded text-xs flex items-center gap-1">
              {getFileIconSmall('video')}
              Video
            </div>
          </div>
        )

      case 'audio':
        return (
          <div className="max-w-md">
            {attachment.url && (
              <audio
                src={attachment.url}
                controls
                className="w-full"
              />
            )}
            <div className="mt-2 text-xs text-muted-foreground flex items-center gap-1">
              {getFileIconSmall('audio')}
              {attachment.name}
            </div>
          </div>
        )

      case 'code':
        return (
          <Card className="p-4 max-w-full overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                {getFileIcon('code')}
                <span className="font-mono text-sm font-medium">{attachment.name}</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => copyToClipboard(attachment.content || '', attachment.id)}
                className="h-6 w-6 p-0 hover:bg-accent/50"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            {attachment.content && (
              <pre className="text-sm overflow-x-auto bg-muted p-3 rounded border">
                <code>{attachment.content}</code>
              </pre>
            )}
          </Card>
        )

      case 'csv':
        return (
          <Card className="p-4 max-w-full overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                {getFileIcon('csv')}
                <span className="font-mono text-sm font-medium">{attachment.name}</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => copyToClipboard(attachment.content || '', attachment.id)}
                className="h-6 w-6 p-0 hover:bg-accent/50"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            {attachment.content && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm border border-border">
                  <tbody>
                    {attachment.content.split('\n').slice(0, 10).map((row, index) => (
                      <tr key={index} className="border-b border-border">
                        {row.split(',').map((cell, cellIndex) => (
                          <td key={cellIndex} className="px-3 py-2 border-r border-border">
                            {cell.trim()}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {attachment.content.split('\n').length > 10 && (
                  <p className="text-xs text-muted-foreground mt-2 text-center">
                    Showing first 10 rows of {attachment.content.split('\n').length} total rows
                  </p>
                )}
              </div>
            )}
          </Card>
        )

      case 'pdf':
        return (
          <Card className="p-3 flex items-center gap-3 hover:bg-accent/50 transition-colors max-w-md">
            {getFileIcon('pdf')}
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate">{attachment.name}</p>
              {attachment.size && (
                <p className="text-xs text-muted-foreground">
                  {formatFileSize(attachment.size)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">PDF Document</p>
            </div>
            <Button variant="ghost" size="sm" className="flex-shrink-0">
              <Download className="h-4 w-4" />
            </Button>
          </Card>
        )

      case 'spreadsheet':
        return (
          <Card className="p-3 flex items-center gap-3 hover:bg-accent/50 transition-colors max-w-md">
            {getFileIcon('spreadsheet')}
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate">{attachment.name}</p>
              {attachment.size && (
                <p className="text-xs text-muted-foreground">
                  {formatFileSize(attachment.size)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">Spreadsheet</p>
            </div>
            <Button variant="ghost" size="sm" className="flex-shrink-0">
              <Download className="h-4 w-4" />
            </Button>
          </Card>
        )

      case 'document':
        return (
          <Card className="p-3 flex items-center gap-3 hover:bg-accent/50 transition-colors max-w-md">
            <div className="flex-shrink-0">{getFileIcon('document')}</div>
            <div className="flex-1 min-w-0 overflow-hidden">
              <p className="font-medium text-sm truncate">{attachment.name}</p>
              {attachment.size && (
                <p className="text-xs text-muted-foreground truncate">
                  {formatFileSize(attachment.size)}
                </p>
              )}
            </div>
            <Button variant="ghost" size="sm" className="flex-shrink-0">
              <Download className="h-4 w-4" />
            </Button>
          </Card>
        )

      default:
        return (
          <Card className="p-3 flex items-center gap-3 hover:bg-accent/50 transition-colors max-w-md">
            <div className="flex-shrink-0">{getFileIcon('file')}</div>
            <div className="flex-1 min-w-0 overflow-hidden">
              <p className="font-medium text-sm truncate">{attachment.name}</p>
              {attachment.size && (
                <p className="text-xs text-muted-foreground truncate">
                  {formatFileSize(attachment.size)}
                </p>
              )}
            </div>
            <Button variant="ghost" size="sm" className="flex-shrink-0">
              <Download className="h-4 w-4" />
            </Button>
          </Card>
        )
    }
  }

  const renderSourceCitations = (content: string, sources: Source[] = []) => {
    if (!sources.length) return content;
    
    // Replace [SOURCE1], [SOURCE2], etc. with clickable citations
    let processedContent = content;
    sources.forEach((source, index) => {
      const sourceId = `SOURCE${index + 1}`;
      const citationRegex = new RegExp(`\\[${sourceId}\\]`, 'g');
      processedContent = processedContent.replace(citationRegex, 
        `<span class="inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-900/50 cursor-pointer transition-all duration-200 hover:shadow-sm" data-source-id="${sourceId}" title="${source.title}">${sourceId}</span>`
      );
    });
    
    return processedContent;
  };


  const renderMessage = (message: ChatMessage) => {
    const isUser = message.role === 'user'
    // Find the last assistant message to only show status on it
    const lastAssistantMessage = messages.filter(msg => msg.role === 'assistant').slice(-1)[0]
    const isLastAssistant = !isUser && message.id === lastAssistantMessage?.id

    return (
      <div
        key={message.id}
        className="px-4 py-4 group"
      >
        <div className={cn(
          "max-w-5xl mx-auto",
          isUser ? "text-right" : "text-left"
        )}>
          {/* Message Content Box */}
          <div className={cn(
            "inline-block",
            isUser ? "ml-auto max-w-3xl" : "mr-auto w-full"
          )}>

            {/* Attachments */}
            {message.attachments && message.attachments.length > 0 && (
              <div className={cn(
                "mb-5 space-y-3",
                isUser ? "text-right" : "text-left"
              )}>
                {message.attachments.map((attachment) => (
                  <div key={attachment.id} className={cn(
                    "inline-block",
                    isUser ? "ml-auto" : "mr-auto"
                  )}>
                    {renderAttachment(attachment)}
                  </div>
                ))}
              </div>
            )}

            {/* Message Details Panel - Moved to TOP for AI messages */}
            {message.role === 'assistant' && (
              <MessageDetailsPanel
                thoughts={message.thoughts}
                isStreaming={message.isStreaming}
                timestamp={message.timestamp}
                statusEvents={[]}
              />
            )}

            <div className={cn(
              "rounded-lg px-4 py-3",
              isUser ? "bg-secondary/50" : "bg-background border border-none",
              (message.content || (message.attachments && message.attachments.length > 0)) ? "block" : "hidden",
              message.attachments && message.attachments.length > 0 && message.content && "mt-3"
            )}>
              {message.content ? (
                <MarkdownRenderer 
                  content={renderSourceCitations(message.content, message.sources || [])}
                  isStreaming={message.isStreaming}
                />
              ) : null}
            </div>

            {/* Sources Display */}
            {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => setSelectedSources(message.sources || [])}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-secondary/50 rounded-lg transition-all duration-200 hover:shadow-md group"
                >
                  <BookOpenIcon className="h-4 w-4" />
                  <span>Sources</span>
                  <div className="flex items-center gap-1.5">
                    {/* {message.sources.slice(0, 3).map((source) => (
                      <div
                        key={source.id}
                        className="w-2 h-2 rounded-full bg-white/70 group-hover:bg-white/90 transition-colors"
                        title={source.domain}
                      />
                    ))} */}
                    <GlobeIcon className="h-4 w-4" />
                    {message.sources.length > 0 && (
                      <span className="text-xs text-white/90 font-medium">{message.sources.length}</span>
                    )}
                  </div>
                </button>
              </div>
            )}

          </div>

          {/* Message Metadata and Actions */}
          <div className={cn(
            "flex items-center gap-3 my-3",
            isUser ? "justify-end" : "justify-start"
          )}>
            {/* Timestamp */}
            {/* <span className="text-xs text-muted-foreground">
              {formatTimestamp(message.timestamp)}
            </span> */}

            {/* Bottom Status Badge - only show on the last assistant message */}
            {message.role === 'assistant' && isLastAssistant && (
              (() => {
                const latestStatus = statusEvents.length > 0 ? statusEvents[statusEvents.length - 1] : null
                const isTerminal = latestStatus?.stage === 'success' || latestStatus?.stage === 'error'
                const showShimmer = message.isStreaming && !isTerminal
                const statusText = latestStatus?.message || (message.isStreaming ? 'Thinking...' : '')

                if (!statusText && !showShimmer) return null

                return (
                  <Badge
                    variant="secondary"
                    className={cn(
                      "text-sm bg-secondary/50 flex items-center gap-1 rounded-md",
                      latestStatus?.stage === 'error' && "bg-red-500/10",
                      latestStatus?.stage === 'success' && "bg-green-500/10"
                    )}
                  >
                    <SparklesIcon className="h-3 w-3" />
                    {showShimmer ? (
                      <ShimmeringText
                        text={statusText}
                        className="text-sm text-muted-foreground/80 leading-relaxed"
                        duration={0.5}
                        transition={{ duration: 0.5, ease: 'easeInOut' }}
                      />
                    ) : (
                      <span className={cn(
                        "text-sm",
                        latestStatus?.stage === 'error' && "text-red-600 dark:text-red-400",
                        latestStatus?.stage === 'success' && "text-green-600 dark:text-green-400"
                      )}>
                        {statusText}
                      </span>
                    )}
                  </Badge>
                )
              })()
            )}

            {/* Message Actions - Only for AI messages */}
            {message.role && (
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copyToClipboard(message.content, message.id)}
                  className="h-6 w-6 p-0 hover:bg-accent/50 rounded-full"
                  title="Copy message"
                >
                  {copiedMessageId === message.id ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  const renderWelcomeMessage = () => (
    <div className="px-4 py-16">
      <div className="max-w-4xl mx-auto text-center">
        <div className="inline-block max-w-2xl">
          <div className="w-16 h-16 bg-gradient-to-br from-primary/20 to-secondary/20 rounded-full flex items-center justify-center mb-6 mx-auto">
            <SparklesIcon className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-4">
            Assistant
          </h1>
          <p className="text-lg text-muted-foreground mb-4 leading-relaxed">
            Your AI assistant for research, document preparation, and insights.
          </p>
          <p className="text-sm text-muted-foreground mb-8 leading-relaxed">
            Use the Assistant from the sidebar to start a new chat and get AI support.
          </p>
          
          
        </div>
      </div>
    </div>
  )

  return (
    <div className={cn("flex flex-col h-full bg-background overflow-hidden", className)}>
      {/* Messages Area */}
      <ScrollArea
        ref={scrollAreaRef}
        className="flex-1 h-full"
        type="always"
      >
        <div className="min-h-full">
          {messages.length === 0 ? (
            renderWelcomeMessage()
          ) : (
            <div className="space-y-0.5">
              {messages.map(renderMessage)}
            </div>
          )}

          {isLoading && (
            <div className="px-4 py-6">
              <div className="max-w-4xl mx-auto text-left">
                <div className="inline-block max-w-3xl mr-auto">
                  <div className="prose prose-sm max-w-none text-foreground leading-relaxed">
                    <div className="flex space-x-1">
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" />
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0.1s' }} />
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
                    </div>
                  </div>
                </div>

                {/* Message Metadata */}
                {/* <div className="flex items-center gap-3 mt-3 justify-start">
                  <div className="flex items-center gap-2">
                    <Avatar className="h-6 w-6 flex-shrink-0">
                      <AvatarFallback className="bg-secondary text-secondary-foreground">
                        <Bot className="h-3 w-3" />
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-xs font-medium text-muted-foreground">
                      AI Assistant
                    </span>
                  </div>
                  <Badge variant="secondary" className="text-xs bg-secondary/50">
                    Typing...
                  </Badge>
                </div> */}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Sources Modal */}
      {selectedSources.length > 0 && (
        <div className="fixed inset-0 bg-black/50 dark:bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl max-w-3xl w-full max-h-[85vh] overflow-hidden border border-gray-200 dark:border-gray-700">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                  <svg className="w-5 h-5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Sources</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{selectedSources.length} reference{selectedSources.length !== 1 ? 's' : ''} found</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedSources([])}
                className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            {/* Content */}
            <div className="p-6 overflow-y-auto max-h-[65vh]">
              <div className="space-y-4">
                {selectedSources.map((source) => (
                  <div key={source.id} className="group border border-gray-200 dark:border-gray-700 rounded-lg p-5 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-all duration-200 hover:shadow-md dark:hover:shadow-lg">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        {/* Source ID and Domain */}
                        <div className="flex items-center gap-3 mb-3">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                            {source.id}
                          </span>
                          <span className="text-sm font-medium text-gray-500 dark:text-gray-400 truncate">
                            {source.domain}
                          </span>
                        </div>
                        
                        {/* Title */}
                        <h4 className="font-semibold text-gray-900 dark:text-white mb-3 leading-tight line-clamp-2">
                          {source.title}
                        </h4>
                        
                        {/* Snippet */}
                        {source.snippet && (
                          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4 leading-relaxed line-clamp-3">
                            {source.snippet}
                          </p>
                        )}
                        
                        {/* Action Button */}
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-all duration-200 group-hover:shadow-sm"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                          </svg>
                          View Source
                        </a>
                      </div>
                      
                      {/* External Link Icon */}
                      <div className="flex-shrink-0">
                        <svg className="w-5 h-5 text-gray-400 dark:text-gray-500 group-hover:text-gray-600 dark:group-hover:text-gray-400 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                        </svg>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            
            {/* Footer */}
            <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
              <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
                Sources are automatically generated from web search results
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Scroll to Bottom Button */}
      {showScrollToBottom && (
        <div className="absolute bottom-4 right-4 z-10">
          <Button
            onClick={scrollToBottom}
            size="sm"
            className="h-10 w-10 rounded-full shadow-lg bg-primary hover:bg-primary/90 text-primary-foreground"
            title="Scroll to bottom"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
          </Button>
        </div>
      )}
    </div>
  )
}
