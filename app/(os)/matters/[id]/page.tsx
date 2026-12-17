'use client';
// /matters/[id]: the Matter Cockpit (tabs via ?tab=, issue detail via ?issue=).
import * as React from 'react';
import { MatterCockpit } from '@/components/os/matter/cockpit';

export default function MatterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  return (
    <React.Suspense fallback={null}>
      <MatterCockpit id={id} />
    </React.Suspense>
  );
}
