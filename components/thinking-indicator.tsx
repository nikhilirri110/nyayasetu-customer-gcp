'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { 
  Scale, 
  Sparkles, 
  Loader2, 
  Brain, 
  Search, 
  FileText, 
  Shield, 
  Lightbulb,
  CheckCircle,
  Clock
} from 'lucide-react'

interface ThinkingStep {
  id: string
  icon: React.ReactNode
  title: string
  description: string
  status: 'pending' | 'active' | 'completed'
}

interface ThinkingIndicatorProps {
  isVisible: boolean
  className?: string
}

export function ThinkingIndicator({ isVisible, className }: ThinkingIndicatorProps) {
  const [currentStep, setCurrentStep] = useState(0)
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set())

  const thinkingSteps = useMemo<ThinkingStep[]>(() => [
    {
      id: 'analyze',
      icon: <Brain className="h-4 w-4" />,
      title: 'Analyzing Query',
      description: 'Understanding your legal question and context',
      status: 'pending'
    },
    {
      id: 'research',
      icon: <Search className="h-4 w-4" />,
      title: 'Research Coordination',
      description: 'Coordinating with Paralegal agent for fact validation',
      status: 'pending'
    },
    {
      id: 'analysis',
      icon: <Scale className="h-4 w-4" />,
      title: 'Legal Analysis',
      description: 'Performing comprehensive legal analysis with LISA',
      status: 'pending'
    },
    {
      id: 'synthesis',
      icon: <Lightbulb className="h-4 w-4" />,
      title: 'Synthesizing Insights',
      description: 'Combining research and analysis for final recommendations',
      status: 'pending'
    },
    {
      id: 'format',
      icon: <FileText className="h-4 w-4" />,
      title: 'Formatting Response',
      description: 'Structuring comprehensive legal advice',
      status: 'pending'
    }
  ], [])

  useEffect(() => {
    if (!isVisible) return

    // Simulate step progression
    const interval = setInterval(() => {
      setCurrentStep(prev => {
        if (prev < thinkingSteps.length - 1) {
          const nextStep = prev + 1
          const currentStep = thinkingSteps[prev]
          if (currentStep) {
            setCompletedSteps(prev => new Set([...prev, currentStep.id]))
          }
          return nextStep
        }
        return prev
      })
    }, 1500)

    return () => clearInterval(interval)
  }, [isVisible, thinkingSteps])

  if (!isVisible) return null

  return (
    <div className={cn("px-4 py-6", className)}>
      <div className="max-w-4xl mx-auto">
        <div className="inline-block max-w-3xl mr-auto">
          {/* Header */}
          <Card className="p-6 bg-gradient-to-r from-primary/5 to-secondary/5 border-primary/20">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 bg-gradient-to-br from-primary/20 to-secondary/20 rounded-full flex items-center justify-center">
                <Scale className="h-6 w-6 text-primary" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <Badge variant="default" className="text-sm">
                    <Sparkles className="h-3 w-3 mr-1" />
                    LISA Mode
                  </Badge>
                  <Badge variant="secondary" className="text-sm">
                    <Clock className="h-3 w-3 mr-1" />
                    Analyzing...
                  </Badge>
                </div>
                <h3 className="text-lg font-semibold text-foreground">
                  LISA is working on your legal query
                </h3>
                <p className="text-sm text-muted-foreground">
                  Multiple AI agents are coordinating to provide comprehensive legal analysis
                </p>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-secondary/30 rounded-full h-2 mb-6">
              <div 
                className="bg-gradient-to-r from-primary to-secondary h-2 rounded-full transition-all duration-1000 ease-out"
                style={{ 
                  width: `${((currentStep + 1) / thinkingSteps.length) * 100}%` 
                }}
              />
            </div>

            {/* Thinking Steps */}
            <div className="space-y-4">
              {thinkingSteps.map((step, index) => {
                const isActive = index === currentStep
                const isCompleted = completedSteps.has(step.id)
                const isPending = index > currentStep

                return (
                  <div
                    key={step.id}
                    className={cn(
                      "flex items-center gap-4 p-4 rounded-lg border transition-all duration-500",
                      isCompleted && "bg-green-50 border-green-200",
                      isActive && "bg-primary/10 border-primary/30 shadow-md",
                      isPending && "bg-muted/50 border-border/50 opacity-60"
                    )}
                  >
                    {/* Step Icon */}
                    <div className={cn(
                      "w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300",
                      isCompleted && "bg-green-100 text-green-600",
                      isActive && "bg-primary/20 text-primary animate-pulse",
                      isPending && "bg-muted text-muted-foreground"
                    )}>
                      {isCompleted ? (
                        <CheckCircle className="h-5 w-5" />
                      ) : isActive ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        step.icon
                      )}
                    </div>

                    {/* Step Content */}
                    <div className="flex-1">
                      <h4 className={cn(
                        "font-medium transition-colors duration-300",
                        isCompleted && "text-green-700",
                        isActive && "text-primary",
                        isPending && "text-muted-foreground"
                      )}>
                        {step.title}
                      </h4>
                      <p className={cn(
                        "text-sm transition-colors duration-300",
                        isCompleted && "text-green-600",
                        isActive && "text-primary/80",
                        isPending && "text-muted-foreground"
                      )}>
                        {step.description}
                      </p>
                    </div>

                    {/* Status Indicator */}
                    <div className="flex items-center gap-2">
                      {isCompleted && (
                        <Badge variant="outline" className="text-green-600 border-green-300">
                          <CheckCircle className="h-3 w-3 mr-1" />
                          Complete
                        </Badge>
                      )}
                      {isActive && (
                        <Badge variant="default">
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                          Active
                        </Badge>
                      )}
                      {isPending && (
                        <Badge variant="secondary">
                          Pending
                        </Badge>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Footer */}
            <div className="mt-6 pt-4 border-t border-border/50">
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4" />
                  <span>Your data is secure and private</span>
                </div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  <span>Powered by advanced AI coordination</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
