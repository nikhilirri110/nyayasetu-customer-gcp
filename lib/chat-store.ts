import type { UIMessage } from 'ai';
import pb from './pocketbase';

// Collection and field names used in PocketBase
const CHATS_COLLECTION = 'chats';
const MESSAGES_COLLECTION = 'chat_messages';

type ChatRecord = {
  id: string;
  caseId: string;
  userId: string;
  title?: string;
  created: string;
  updated: string;
  status: string;
  metadata?: Record<string, any>;
};

type MessageRecord = {
  id: string;
  chatId: string;
  role: string;
  content: string;
  agent?: string;
  attachments?: Record<string, any>;
  metadata?: Record<string, any>;
  created: string;
  updated: string;
};

export async function loadChat(caseId: string): Promise<UIMessage[]> {
  try {
    if (!caseId) return [];
    
    // First find the chat record for this case
    const chatRecord = await pb
      .collection(CHATS_COLLECTION)
      .getFirstListItem<ChatRecord>(`caseId="${caseId}"`);
    
    if (!chatRecord) return [];
    
    // Then get all messages for this chat
    const messages = await pb
      .collection(MESSAGES_COLLECTION)
      .getList<MessageRecord>(1, 1000, {
        filter: `chatId="${chatRecord.id}"`,
        sort: 'created'
      });
    
    // Sort messages by their original timestamp if available, otherwise by created timestamp
    const sortedMessages = messages.items.sort((a, b) => {
      const timestampA = a.metadata?.timestamp || a.created;
      const timestampB = b.metadata?.timestamp || b.created;
      return new Date(timestampA).getTime() - new Date(timestampB).getTime();
    });
    
    // Convert to UIMessage format
    const chatMessages = sortedMessages.map((msg: MessageRecord) => ({
      id: msg.id,
      role: msg.role as 'user' | 'assistant' | 'system',
      parts: [{ type: 'text' as const, text: msg.content }]
    }));
    
    return chatMessages;
  } catch {
    // If not found or any error, return empty history
    return [];
  }
}

export async function saveChat({ caseId, messages }: { caseId: string; messages: UIMessage[] }) {
  if (!caseId) return;

  try {
    // Try to find an existing chat record by caseId
    let existingChat: ChatRecord | null = null;
    try {
      const found = await pb
        .collection(CHATS_COLLECTION)
        .getFirstListItem<ChatRecord>(`caseId="${caseId}"`);
      existingChat = found as any as ChatRecord;
    } catch {
      existingChat = null;
    }

    if (existingChat) {
      // Update existing chat - first delete old messages
      const oldMessages = await pb
        .collection(MESSAGES_COLLECTION)
        .getList<MessageRecord>(1, 1000, {
          filter: `chatId="${existingChat.id}"`
        });
      
      for (const msg of oldMessages.items) {
        await pb.collection(MESSAGES_COLLECTION).delete(msg.id);
      }
      
      // Then add new messages with preserved timestamps
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        // Extract text content from parts
        const textContent = msg.parts
          ?.filter(part => part.type === 'text')
          ?.map(part => part.text)
          ?.join(' ') || '';
        
        if (textContent.trim()) {
          // Preserve original message order by using a sequence-based timestamp
          // If message has a timestamp in metadata, use it; otherwise create sequential timestamps
          let messageTimestamp: string;
          if (msg.metadata && (msg.metadata as any).timestamp) {
            messageTimestamp = (msg.metadata as any).timestamp;
          } else {
            // Create sequential timestamps to preserve order
            const baseTime = new Date();
            baseTime.setMilliseconds(baseTime.getMilliseconds() + i);
            messageTimestamp = baseTime.toISOString();
          }
          
          await pb.collection(MESSAGES_COLLECTION).create({
            chatId: existingChat.id,
            role: msg.role,
            content: textContent,
            created: messageTimestamp
          });
        }
      }
    } else {
      // Create new chat record
      const newChat = await pb.collection(CHATS_COLLECTION).create({
        caseId,
        userId: pb.authStore.model?.id || 'anonymous',
        status: 'active'
      });
      
      // Add messages to the new chat with preserved timestamps
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        // Extract text content from parts
        const textContent = msg.parts
          ?.filter(part => part.type === 'text')
          ?.map(part => part.text)
          ?.join(' ') || '';
        
        if (textContent.trim()) {
          // Preserve original message order by using a sequence-based timestamp
          // If message has a timestamp in metadata, use it; otherwise create sequential timestamps
          let messageTimestamp: string;
          if (msg.metadata && (msg.metadata as any).timestamp) {
            messageTimestamp = (msg.metadata as any).timestamp;
          } else {
            // Create sequential timestamps to preserve order
            const baseTime = new Date();
            baseTime.setMilliseconds(baseTime.getMilliseconds() + i);
            messageTimestamp = baseTime.toISOString();
          }
          
          await pb.collection(MESSAGES_COLLECTION).create({
            chatId: newChat.id,
            role: msg.role,
            content: textContent,
            created: messageTimestamp
          });
        }
      }
    }
  } catch {
    // Intentionally swallow errors to avoid breaking the response stream
    console.error('Error saving chat: Unknown error');
  }
}

export async function deleteChat(caseId: string) {
    if (!caseId) return;

    try {
        // Try to find an existing chat record by caseId
        let existingChat: ChatRecord | null = null;
        try {
            const found = await pb
                .collection(CHATS_COLLECTION)
                .getFirstListItem<ChatRecord>(`caseId="${caseId}"`);
            existingChat = found as any as ChatRecord;
        } catch {
            existingChat = null;
        }

        if (existingChat) {
            // First delete all messages for this chat
            const messages = await pb
                .collection(MESSAGES_COLLECTION)
                .getList<MessageRecord>(1, 1000, {
                    filter: `chatId="${existingChat.id}"`
                });
            
            for (const msg of messages.items) {
                await pb.collection(MESSAGES_COLLECTION).delete(msg.id);
            }
            
            // Then delete the chat record itself
            await pb.collection(CHATS_COLLECTION).delete(existingChat.id);
        }
        // If no existing chat, nothing to delete - this is fine
        return true;
    } catch (_err) {
        // Intentionally swallow errors to avoid breaking the response stream
        console.error('Error deleting chat:', _err);
        return false;
    }
}


