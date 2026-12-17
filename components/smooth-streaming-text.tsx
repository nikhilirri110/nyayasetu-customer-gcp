'use client'

import React, { useState, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

interface SmoothStreamingTextProps {
  content: string
  isStreaming?: boolean
  className?: string
  speed?: number // characters per second
  onComplete?: () => void
}

export function SmoothStreamingText({ 
  content, 
  isStreaming = false, 
  className,
  speed = 20, // Default 20 characters per second
  onComplete
}: SmoothStreamingTextProps) {
  const [displayedContent, setDisplayedContent] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)
  const lastContentRef = useRef('')
  const startIndexRef = useRef(0)

  useEffect(() => {
    // If content hasn't changed, don't restart typing
    if (content === lastContentRef.current) {
      return
    }

    // Clear any existing interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }

    // If not streaming or content is empty, show immediately
    if (!isStreaming || !content) {
      setDisplayedContent(content)
      lastContentRef.current = content
      setIsTyping(false)
      onComplete?.()
      return
    }

    // If content is shorter than what we have, show immediately (backspace effect)
    if (content.length < displayedContent.length) {
      setDisplayedContent(content)
      lastContentRef.current = content
      setIsTyping(false)
      onComplete?.()
      return
    }

    // Start typing from where we left off
    const startIndex = Math.max(0, displayedContent.length)
    startIndexRef.current = startIndex
    setIsTyping(true)

    let currentIndex = startIndex
    const delay = 1000 / speed // Convert characters per second to delay in ms

    intervalRef.current = setInterval(() => {
      if (currentIndex < content.length) {
        setDisplayedContent(content.substring(0, currentIndex + 1))
        currentIndex++
      } else {
        // Typing complete
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
        setIsTyping(false)
        lastContentRef.current = content
        onComplete?.()
      }
    }, delay)

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [content, isStreaming, speed, onComplete, displayedContent.length])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
      }
    }
  }, [])

  return (
    <div className={cn("relative", className)}>
      <span>{displayedContent}</span>
      {isTyping && (
        <span className="inline-block w-0.5 h-4 bg-primary animate-pulse ml-0.5" />
      )}
    </div>
  )
}

interface StreamingMessageProps {
  content: string
  isStreaming?: boolean
  className?: string
  speed?: number
  onComplete?: () => void
  children?: React.ReactNode
}

export function StreamingMessage({ 
  content, 
  isStreaming = false, 
  className,
  speed = 20,
  onComplete,
  children
}: StreamingMessageProps) {
  const [isComplete, setIsComplete] = useState(false)

  const handleComplete = () => {
    setIsComplete(true)
    onComplete?.()
  }

  return (
    <div className={cn("relative", className)}>
      <SmoothStreamingText
        content={content}
        isStreaming={isStreaming && !isComplete}
        speed={speed}
        onComplete={handleComplete}
      />
      {children}
    </div>
  )
}

interface StreamingThoughtsProps {
  thoughts: string
  isStreaming?: boolean
  className?: string
  speed?: number
  onComplete?: () => void
}

export function StreamingThoughts({ 
  thoughts, 
  isStreaming = false, 
  className,
  speed = 15, // Slightly slower for thoughts
  onComplete
}: StreamingThoughtsProps) {
  const [displayedThoughts, setDisplayedThoughts] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)
  const lastThoughtsRef = useRef('')

  useEffect(() => {
    // If thoughts haven't changed, don't restart typing
    if (thoughts === lastThoughtsRef.current) {
      return
    }

    // Clear any existing interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }

    // If not streaming or thoughts are empty, show immediately
    if (!isStreaming || !thoughts) {
      setDisplayedThoughts(thoughts)
      lastThoughtsRef.current = thoughts
      setIsTyping(false)
      onComplete?.()
      return
    }

    // If thoughts are shorter than what we have, show immediately
    if (thoughts.length < displayedThoughts.length) {
      setDisplayedThoughts(thoughts)
      lastThoughtsRef.current = thoughts
      setIsTyping(false)
      onComplete?.()
      return
    }

    // Start typing from where we left off
    const startIndex = Math.max(0, displayedThoughts.length)
    setIsTyping(true)

    let currentIndex = startIndex
    const delay = 1000 / speed

    intervalRef.current = setInterval(() => {
      if (currentIndex < thoughts.length) {
        setDisplayedThoughts(thoughts.substring(0, currentIndex + 1))
        currentIndex++
      } else {
        // Typing complete
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
        setIsTyping(false)
        lastThoughtsRef.current = thoughts
        onComplete?.()
      }
    }, delay)

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [thoughts, isStreaming, speed, onComplete, displayedThoughts.length])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
      }
    }
  }, [])

  return (
    <div className={cn("relative", className)}>
      <span className="text-muted-foreground text-sm italic">
        {displayedThoughts}
      </span>
      {isTyping && (
        <span className="inline-block w-0.5 h-3 bg-muted-foreground animate-pulse ml-0.5" />
      )}
    </div>
  )
}
