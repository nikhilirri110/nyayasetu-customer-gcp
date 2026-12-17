'use client';

import { useState } from 'react';
import { CalendarDays, Check, FilePenLine, FileText, Loader2, Mail, ShieldCheck, Table2, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface ConnectorActionData {
  id: string;
  provider: 'google' | 'microsoft' | 'docusign';
  operation: string;
  preview: {
    title: string;
    description: string;
    details: Array<{ label: string; value: string }>;
    risk: 'read' | 'write' | 'send';
  };
  expiresAt: string;
}
export type ConnectorActionCardStatus = 'pending' | 'approved' | 'rejected';

const PROVIDER_LABELS: Record<ConnectorActionData['provider'], string> = {
  google: 'Google',
  microsoft: 'Microsoft',
  docusign: 'DocuSign',
};

function iconFor(operation: string) {
  if (operation.startsWith('docusign_')) return FilePenLine;
  if (operation.startsWith('email_')) return Mail;
  if (operation.startsWith('calendar_') || operation === 'meeting_create') return CalendarDays;
  if (operation.startsWith('spreadsheet_')) return Table2;
  if (operation.startsWith('teams_')) return Users;
  return FileText;
}

export function ConnectorActionApprovalCard({
  action,
  actionable,
  status,
  onApprove,
  onReject,
}: {
  action: ConnectorActionData;
  actionable: boolean;
  status: ConnectorActionCardStatus;
  onApprove: () => Promise<void>;
  onReject: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const Icon = iconFor(action.operation);

  const run = async (kind: 'approve' | 'reject') => {
    setBusy(kind);
    try {
      await (kind === 'approve' ? onApprove() : onReject());
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="my-3 w-full max-w-xl rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <ShieldCheck className="size-4" />
          Confirmation required
        </div>
        <span className="text-xs text-muted-foreground">
          {PROVIDER_LABELS[action.provider]}
        </span>
      </div>

      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold leading-5">{action.preview.title}</h3>
          <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{action.preview.description}</p>
        </div>
      </div>

      <dl className="mt-3 divide-y rounded-md border bg-muted/20 px-3">
        {action.preview.details.map((detail, index) => (
          <div key={`${detail.label}-${index}`} className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2 text-xs">
            <dt className="text-muted-foreground">{detail.label}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words text-foreground/90">{detail.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex items-center gap-2">
        {status === 'approved' ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-green-600 dark:text-green-500">
            <Check className="size-4" /> Approved
          </span>
        ) : status === 'rejected' ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
            <X className="size-4" /> Rejected
          </span>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              disabled={!actionable || busy !== null}
              onClick={() => void run('reject')}
            >
              {busy === 'reject' && <Loader2 className="size-3.5 animate-spin" />}
              Reject
            </Button>
            <Button
              type="button"
              size="sm"
              className={cn('h-8', action.preview.risk === 'send' && 'bg-amber-600 text-white hover:bg-amber-700')}
              disabled={!actionable || busy !== null}
              onClick={() => void run('approve')}
            >
              {busy === 'approve' && <Loader2 className="size-3.5 animate-spin" />}
              Confirm and continue
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
