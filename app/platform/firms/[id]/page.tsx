'use client';
import * as React from 'react';
import { FirmDetail } from '@/components/os/platform/firm-detail';

export default function FirmPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  return <FirmDetail id={id} />;
}
