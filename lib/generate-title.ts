import { generateText } from 'ai';
import { gatewayModel } from '@/lib/ai-gateway';

export async function generateTitle(message: any) {
  try {

    if (!message) {
      return null;
    }

    // Extract message text - handle both string and object formats
    let messageText: string;
    if (typeof message === 'string') {
      messageText = message;
    } else if (message?.parts && Array.isArray(message.parts)) {
      // Extract text from parts array
      messageText = message.parts
        .map((p: any) => (p.type === 'text' ? p.text : ''))
        .join(' ')
        .trim();
    } else if (message?.content) {
      messageText = typeof message.content === 'string' ? message.content : String(message.content);
    } else {
      messageText = String(message);
    }

    if (!messageText || messageText.trim().length === 0) {
      return null;
    }

    // System prompt for enhancing high-quality description
    const systemPrompt = `You are an expert legal assistant helping users to write better titles for their chats. Generate a title for the chat based on the last message:

Guidelines:
- Ensure the title is relevant to the content provided
- Ensure the title is concise and to the point
- Ensure the title is grammatically correct and easy to understand
- Ensure the title is around 3 to 8 words long and should be a single sentence

Return ONLY the title no other text or formatting or explanation.
`;

    const userPrompt = `Please generate a title for the chat based on the last message: 

The last message is:
"${messageText.trim()}"
`;

    const result = await generateText({
      model: gatewayModel(),
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.1,
    });

    return result.text.trim().replace(/^["']|["']$/g, '');

  } catch (error) {
    console.error('Error generating title:', error);
    
    return null;
  }
}
