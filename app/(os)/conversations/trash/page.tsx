'use client';
// Recently discarded: recordings set aside in the last 24 hours, each with
// Restore. After 24 hours they leave the list; the data stays on the server.
import * as React from 'react';
import { TrashView } from '@/components/os/listening/recordings-view';

export default function RecentlyDiscardedPage() {
  return <TrashView />;
}
