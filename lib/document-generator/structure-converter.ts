import { generateObject } from 'ai';
import { gatewayModel } from '@/lib/ai-gateway';
import { DocumentStructureSchema, type DocumentStructure } from './types';
import { STRUCTURE_CONVERSION_PROMPT } from './legal-document-skill';

type ConverterProvider = 'openai' | 'gemini' | 'claude';

/**
 * Convert draft text to a typed DocumentStructure that the assembler renders
 * to .docx via the `docx` npm package — every section is code-generated, no
 * generic prose. All providers now route through the shared AI gateway
 * (lib/ai-gateway), so the `provider` argument is kept only for call-site
 * compatibility; the model is chosen by AI_MODEL / the gateway config.
 */
export async function convertToStructuredDocument(
  draft: string,
  _provider: ConverterProvider = 'openai'
): Promise<DocumentStructure> {
  const userPrompt = `Convert this draft to a structured professional legal document.\nIMPORTANT:\n- Always set documentTitle to the document type/name.\n- Always set metadata.isCourtFiling: true ONLY for court filings (motions, briefs, complaints), false for everything else (letters, memos, contracts).\n- Only populate courtName/plaintiff/defendant when isCourtFiling is true.\n- NO newline characters in content, each paragraph must be a separate section.\n- Use the new section types (exhibit, affidavit, declaration, certificateOfService, tableOfAuthorities, verificationBlock, recitals, clauseSection, definitionList, scheduleHeader) when appropriate for the document type.\n\n${draft}`;

  const result = await generateObject({
    model: gatewayModel(),
    schema: DocumentStructureSchema,
    system: STRUCTURE_CONVERSION_PROMPT,
    prompt: userPrompt,
    temperature: 0.2,
  });

  return result.object;
}
