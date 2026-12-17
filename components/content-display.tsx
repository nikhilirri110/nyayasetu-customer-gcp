'use client'

import React from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { 
  Scale, 
  Sparkles, 
  Copy, 
  Check,
  FileText,
  Lightbulb,
  AlertTriangle,

  BookOpen,
  Shield,
  Target,
  TrendingUp
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'

// Import KaTeX CSS for math rendering
import 'katex/dist/katex.min.css'

interface ContentDisplayProps {
  content: string
  isAgenticMode: boolean
  className?: string
}

export function ContentDisplay({ content, isAgenticMode, className }: ContentDisplayProps) {
  const [copied, setCopied] = React.useState(false)

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy text: ', err)
    }
  }

  // Extract structured content if available
  const extractStructuredContent = (text: string) => {
    const sections: { [key: string]: string } = {}
    
    // Try to find common section patterns
    const sectionPatterns = [
      { key: 'executiveSummary', pattern: /executive summary:?\s*(.*?)(?=\n\n|legal analysis:|recommendations:|risks:|next steps:|$)/i },
      { key: 'legalAnalysis', pattern: /legal analysis:?\s*(.*?)(?=\n\n|recommendations:|risks:|next steps:|$)/i },
      { key: 'recommendations', pattern: /recommendations:?\s*(.*?)(?=\n\n|risks:|next steps:|$)/i },
      { key: 'risks', pattern: /risks and considerations:?\s*(.*?)(?=\n\n|next steps:|$)/i },
      { key: 'nextSteps', pattern: /next steps:?\s*(.*?)(?=\n\n|$)/i }
    ]

    sectionPatterns.forEach(({ key, pattern }) => {
      const match = text.match(pattern)
      if (match && match[1]) {
        sections[key] = match[1].trim()
      }
    })

    return sections
  }

  const structuredContent = extractStructuredContent(content)
  const hasStructuredContent = Object.keys(structuredContent).length > 0

  return (
    <div className={cn("px-4 py-6", className)}>
      <div className="max-w-4xl mx-auto">
        <div className="inline-block max-w-3xl mr-auto">
          {/* Header */}
          <Card className="p-6 bg-gradient-to-r from-green-50 to-blue-50 border-green-200">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-gradient-to-br from-green-100 to-blue-100 rounded-full flex items-center justify-center">
                  <Scale className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="default" className="bg-green-100 text-green-700 border-green-300">
                      <Sparkles className="h-3 w-3 mr-1" />
                      Analysis Complete
                    </Badge>
                    {isAgenticMode && (
                      <Badge variant="outline" className="border-blue-300 text-blue-700">
                        <BookOpen className="h-3 w-3 mr-1" />
                        Multi-Agent
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-foreground">
                    LISA Legal Analysis
                  </h3>
                </div>
              </div>
              
              <Button
                variant="outline"
                size="sm"
                onClick={copyToClipboard}
                className="hover:bg-green-50"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-green-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span className="ml-2">{copied ? 'Copied!' : 'Copy'}</span>
              </Button>
            </div>

            {/* Structured Content Display */}
            {hasStructuredContent ? (
              <div className="space-y-6">
                {/* Executive Summary */}
                {structuredContent.executiveSummary && (
                  <div className="bg-white/80 rounded-lg p-4 border border-green-200">
                    <div className="flex items-center gap-2 mb-3">
                      <Target className="h-4 w-4 text-green-600" />
                      <h4 className="font-semibold text-green-800">Executive Summary</h4>
                    </div>
                    <p className="text-sm text-gray-700 leading-relaxed">
                      {structuredContent.executiveSummary}
                    </p>
                  </div>
                )}

                {/* Legal Analysis */}
                {structuredContent.legalAnalysis && (
                  <div className="bg-white/80 rounded-lg p-4 border border-blue-200">
                    <div className="flex items-center gap-2 mb-3">
                      <Scale className="h-4 w-4 text-blue-600" />
                      <h4 className="font-semibold text-blue-800">Legal Analysis</h4>
                    </div>
                    <p className="text-sm text-gray-700 leading-relaxed">
                      {structuredContent.legalAnalysis}
                    </p>
                  </div>
                )}

                {/* Recommendations */}
                {structuredContent.recommendations && (
                  <div className="bg-white/80 rounded-lg p-4 border border-purple-200">
                    <div className="flex items-center gap-2 mb-3">
                      <Lightbulb className="h-4 w-4 text-purple-600" />
                      <h4 className="font-semibold text-purple-800">Recommendations</h4>
                    </div>
                    <div className="text-sm text-gray-700 leading-relaxed">
                      {structuredContent.recommendations.split('\n').map((rec, index) => (
                        <div key={index} className="flex items-start gap-2 mb-2">
                          <div className="w-2 h-2 bg-purple-400 rounded-full mt-2 flex-shrink-0" />
                          <span>{rec.trim()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Risks and Considerations */}
                {structuredContent.risks && (
                  <div className="bg-white/80 rounded-lg p-4 border border-orange-200">
                    <div className="flex items-center gap-2 mb-3">
                      <AlertTriangle className="h-4 w-4 text-orange-600" />
                      <h4 className="font-semibold text-orange-800">Risks & Considerations</h4>
                    </div>
                    <div className="text-sm text-gray-700 leading-relaxed">
                      {structuredContent.risks.split('\n').map((risk, index) => (
                        <div key={index} className="flex items-start gap-2 mb-2">
                          <div className="w-2 h-2 bg-orange-400 rounded-full mt-2 flex-shrink-0" />
                          <span>{risk.trim()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Next Steps */}
                {structuredContent.nextSteps && (
                  <div className="bg-white/80 rounded-lg p-4 border border-indigo-200">
                    <div className="flex items-center gap-2 mb-3">
                      <TrendingUp className="h-4 w-4 text-indigo-600" />
                      <h4 className="font-semibold text-indigo-800">Next Steps</h4>
                    </div>
                    <div className="text-sm text-gray-700 leading-relaxed">
                      {structuredContent.nextSteps.split('\n').map((step, index) => (
                        <div key={index} className="flex items-start gap-2 mb-2">
                          <div className="w-2 h-2 bg-indigo-400 rounded-full mt-2 flex-shrink-0" />
                          <span>{step.trim()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Fallback to markdown rendering */
              <div className="bg-white/80 rounded-lg p-4 border border-gray-200">
                <div className="prose prose-sm max-w-none text-gray-700 leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex, rehypeHighlight]}
                    components={{
                      code({ className, children, ...props }) {
                        const match = /language-(\w+)/.exec(className || '')
                        return match ? (
                          <pre className="bg-gray-100 border rounded-md p-3 overflow-x-auto">
                            <code className={className} {...props}>
                              {children}
                            </code>
                          </pre>
                        ) : (
                          <code className="bg-gray-100 px-1.5 py-0.5 rounded text-sm font-mono" {...props}>
                            {children}
                          </code>
                        )
                      },
                      table({ children }) {
                        return (
                          <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200">
                              {children}
                            </table>
                          </div>
                        )
                      },
                      a({ href, children }) {
                        return (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline"
                          >
                            {children}
                          </a>
                        )
                      }
                    }}
                  >
                    {content}
                  </ReactMarkdown>
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="mt-6 pt-4 border-t border-green-200">
              <div className="flex items-center justify-between text-sm text-gray-600">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4" />
                  <span>Analysis completed with AI coordination</span>
                </div>
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  <span>Ready for your legal review</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
