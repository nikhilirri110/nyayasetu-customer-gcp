'use client';
// Recordings: every conversation the lawyer started from listening mode,
// newest first, with Recently discarded above when there is any.
import * as React from 'react';
import { RecordingsView } from '@/components/os/listening/recordings-view';

export default function RecordingsPage() {
  return <RecordingsView />;
}
