'use client';
// /library: everything the firm knows (playbooks, clauses, templates & precedents, firm memory, search).
import * as React from 'react';
import { Library } from '@/components/os/library/library';

export default function LibraryPage() {
  return (
    <React.Suspense fallback={null}>
      <Library />
    </React.Suspense>
  );
}
