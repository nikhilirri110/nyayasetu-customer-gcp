import { describe, expect, it } from 'vitest'
import {
  REFINE_SYSTEM_PROMPT,
  buildRefineUserPrompt,
  postprocessRefinedText,
} from '@/lib/ai-refine'

describe('postprocessRefinedText', () => {
  it('trims whitespace', () => {
    expect(postprocessRefinedText('  hello  ')).toBe('hello')
  })
  it('strips a single leading/trailing quote pair', () => {
    expect(postprocessRefinedText('"quoted text"')).toBe('quoted text')
    expect(postprocessRefinedText("'quoted text'")).toBe('quoted text')
  })
  it('keeps interior quotes', () => {
    expect(postprocessRefinedText('say "hi" now')).toBe('say "hi" now')
  })
})

describe('buildRefineUserPrompt', () => {
  it('embeds the raw text in quotes', () => {
    const prompt = buildRefineUserPrompt('draft a lease')
    expect(prompt).toContain('"draft a lease"')
    expect(prompt).toContain('Please enhance this description')
  })
})

describe('REFINE_SYSTEM_PROMPT', () => {
  it('keeps the legal-assistant instruction verbatim', () => {
    expect(REFINE_SYSTEM_PROMPT).toContain('You are an expert legal assistant')
    expect(REFINE_SYSTEM_PROMPT).toContain('Return ONLY the enhanced description')
  })
})
