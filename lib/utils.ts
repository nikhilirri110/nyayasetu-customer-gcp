import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { marked } from "marked"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Converts markdown text to HTML
 * Detects if content is already HTML and returns it as-is
 */
export function markdownToHtml(content: string): string {
  if (!content || typeof content !== 'string') {
    return content || ''
  }

  // Check if content is already HTML (simple heuristic)
  // If it contains HTML tags and doesn't look like markdown, return as-is
  const hasHtmlTags = /<[a-z][\s\S]*>/i.test(content)
  const hasMarkdownSyntax = /^#{1,6}\s|^\*\*|^-\s|^\d+\.\s|^```|^```/m.test(content)
  
  // If it has HTML tags but no markdown syntax, assume it's already HTML
  if (hasHtmlTags && !hasMarkdownSyntax) {
    return content
  }

  try {
    // Configure marked options (v17 API)
    const markedOptions = {
      breaks: true,
      gfm: true,
    }
    
    // Convert markdown to HTML using marked.parse with options
    const html = marked.parse(content, markedOptions) as string
    return html
  } catch (error) {
    console.error('Error converting markdown to HTML:', error)
    // Fallback: return as-is if conversion fails
    return content
  }
}

/** The Nyaya Setu voice panel floats above every sheet and dialog: touching it must not close them. */
export function keepOpenForVoice<E extends { target: EventTarget | null; preventDefault: () => void }>(handler?: (e: E) => void) {
  return (e: E) => {
    const t = e.target as Element | null
    if (t?.closest?.('[data-lisa-voice]')) { e.preventDefault(); return }
    handler?.(e)
  }
}
