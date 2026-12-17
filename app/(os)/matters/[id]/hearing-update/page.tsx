'use client';
// /matters/[id]/hearing-update?h=<deadline>: what happened at today's hearing
// (the evening push hearing_update opens it through /m/matters/<id>/hearing-update).
import * as React from 'react';
import { HearingUpdate } from '@/components/os/hearing/hearing-update';

export default function HearingUpdatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  return (
    <React.Suspense fallback={null}>
      <HearingUpdate id={id} />
    </React.Suspense>
  );
}
