import { generateText } from 'ai';
import { gatewayModel } from '@/lib/ai-gateway';

/**
 * Shared "improve this message" refinement used by the web composer
 * (/api/ai/refine) and the mobile app (/api/mobile/ai/refine). The prompt and
 * post-processing are byte-identical to the original web route so both
 * surfaces produce the same output.
 */

export const REFINE_SYSTEM_PROMPT = `You are an expert legal assistant helping users to write better descriptions. Enhance the description to be more detailed and comprehensive:

Guidelines:
- Ensure the description is relevant to the content provided
- Ensure the description is concise and to the point
- Ensure the description is grammatically correct and easy to understand
- Ensure the description is engaging and interesting
- Ensure the description is detailed and comprehensive
- Ensure the description is specific and actionable
- Ensure the description is easy to understand
- Ensure the description is grammatically correct
- Ensure the description is not too long or too short

Return ONLY the enhanced description no other text or formatting or explanation.
`;

export function buildRefineUserPrompt(text: string): string {
  return `Please enhance this description: 

"${text}"

Return the enhanced description only no other text or formatting or explanation.`;
}

export function postprocessRefinedText(text: string): string {
  return text.trim().replace(/^["']|["']$/g, '');
}

export async function refineText(text: string): Promise<string> {
  const result = await generateText({
    model: gatewayModel(),
    system: REFINE_SYSTEM_PROMPT,
    prompt: buildRefineUserPrompt(text),
    temperature: 0.1,
  });
  return postprocessRefinedText(result.text);
}
