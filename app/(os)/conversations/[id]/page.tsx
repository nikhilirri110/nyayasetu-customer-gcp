'use client';
// A conversation from listening mode: live transcript, Nyaya Setu's reading, filing
// to a matter, and what is still missing (India pilot 2.1).
import * as React from 'react';
import { ConversationView } from '@/components/os/listening/conversation-view';

export default function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  return <ConversationView id={id} />;
}
