'use client'

import React, { useState, useEffect, useRef } from 'react'
import { Suggestions, Suggestion } from '@/components/ai-elements/suggestion'
import { cn } from '@/lib/utils'
import { Loader2 } from 'lucide-react'

interface SuggestedQuestionsProps {
  lastAssistantMessage: string
  onQuestionSelect: (question: string) => void
  className?: string
}

export function SuggestedQuestions({ 
  lastAssistantMessage, 
  onQuestionSelect, 
  className 
}: SuggestedQuestionsProps) {
  const [questions, setQuestions] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isDismissed, setIsDismissed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastProcessedMessage, setLastProcessedMessage] = useState<string>('')
  const abortControllerRef = useRef<AbortController | null>(null)

  // Generate questions when last assistant message changes (but only once per message)
  useEffect(() => {
    if (!lastAssistantMessage || 
        lastAssistantMessage.trim().length === 0 || 
        lastAssistantMessage === lastProcessedMessage) {
      return
    }

    // If this is a new assistant message (different from last processed), reset dismissed state
    setIsDismissed(false)

    const generateQuestions = async () => {
      // Cancel any ongoing request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      
      // Create new abort controller for this request
      const newAbortController = new AbortController()
      abortControllerRef.current = newAbortController
      
      // Add a small delay to ensure the message is fully processed
      await new Promise(resolve => setTimeout(resolve, 500))
      
      // Check if request was cancelled during delay
      if (newAbortController.signal.aborted) {
        return
      }
      
      setIsLoading(true)
      setError(null)
      
      try {
        const response = await fetch('/api/ai/suggested-questions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            lastResponse: lastAssistantMessage
          }),
          signal: newAbortController.signal
        })

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`)
        }

        const data = await response.json()
        
        if (data.success && Array.isArray(data.questions)) {
          setQuestions(data.questions)
          setLastProcessedMessage(lastAssistantMessage) // Mark this message as processed
        } else {
          throw new Error(data.error || 'Failed to generate questions')
        }
      } catch (err) {
        // Don't show error if request was aborted
        if (err instanceof Error && err.name === 'AbortError') {
          return
        }
        
        console.error('Error generating suggested questions:', err)
        setError(err instanceof Error ? err.message : 'Failed to generate questions')
        // Set fallback questions
        setQuestions([
          "Can you elaborate on this point?",
          "What are the key considerations here?",
          "How does this apply in practice?"
        ])
        setLastProcessedMessage(lastAssistantMessage) // Mark as processed even on error
      } finally {
        setIsLoading(false)
      }
    }

    generateQuestions()
  }, [lastAssistantMessage, lastProcessedMessage])

  // Cleanup effect to abort requests on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
  }, [])

  // Don't render if dismissed or no questions
  if (isDismissed || (questions.length === 0 && !isLoading)) {
    return null
  }

  const handleQuestionClick = (question: string) => {
    onQuestionSelect(question)
    // Reset state for next assistant response
    setIsDismissed(true)
    setLastProcessedMessage('') // Reset so next assistant message can generate new questions
  }

  return (
    <div
      className={cn(
        // Align with chat input container
        "max-w-5xl mx-auto px-3 pb-2",
        className,
      )}
    >
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-2">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          <span className="text-xs text-muted-foreground">
            Generating suggestions...
          </span>
        </div>
      ) : error ? (
        <div className="flex items-center justify-center py-2">
          <span className="text-xs text-destructive">
            Error generating suggestions
          </span>
        </div>
      ) : questions.length > 0 ? (
        <Suggestions className="w-full">
          {questions.map((question, index) => (
            <Suggestion
              key={index}
              suggestion={question}
              onClick={handleQuestionClick}
              variant="outline"
              size="sm"
            />
          ))}
        </Suggestions>
      ) : null}
    </div>
  )
}
