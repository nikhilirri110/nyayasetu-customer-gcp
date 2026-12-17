'use client';
// /acks/[id]: an acknowledgement Nyaya Setu is waiting for (push ack_needed opens it
// through /m/acks/<id>), or one already given, read only.
import * as React from 'react';
import { AckPage } from '@/components/os/acks/ack-page';

export default function AcknowledgementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  return <AckPage id={id} />;
}
