import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConnectorActionApprovalCard, type ConnectorActionData } from '@/components/connector-action-approval-card';
import { dedupeConnectorActionsForCards } from '@/lib/connectors/connector-action-card-dedupe';

const action: ConnectorActionData = {
  id: 'action123456789',
  provider: 'docusign',
  operation: 'docusign_create_draft',
  preview: {
    title: 'Create DocuSign draft',
    description: 'Create a draft envelope in DocuSign.',
    risk: 'write',
    details: [
      { label: 'Document ID', value: 'Sample-NDA.pdf (vault id: doc123456789)' },
    ],
  },
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

describe('ConnectorActionApprovalCard', () => {
  it('renders DocuSign provider labels without falling back to Microsoft', () => {
    const html = renderToStaticMarkup(
      <ConnectorActionApprovalCard
        action={action}
        actionable={false}
        status="pending"
        onApprove={async () => {}}
        onReject={async () => {}}
      />,
    );

    expect(html).toContain('DocuSign');
    expect(html).toContain('Create DocuSign draft');
    expect(html).not.toContain('Microsoft');
  });

  it('renders disabled confirmation buttons when the action is not actionable yet', () => {
    const html = renderToStaticMarkup(
      <ConnectorActionApprovalCard
        action={action}
        actionable={false}
        status="pending"
        onApprove={async () => {}}
        onReject={async () => {}}
      />,
    );

    expect(html).toContain('disabled=""');
  });

  it('dedupes equivalent connector actions and keeps the newest row id', () => {
    const duplicate = { ...action, id: 'newer-action123' };
    const other = {
      ...action,
      id: 'different-action123',
      operation: 'docusign_send_approved_draft',
      preview: { ...action.preview, title: 'Send DocuSign draft' },
    };

    expect(dedupeConnectorActionsForCards([action, duplicate, other]).map((a) => a.id)).toEqual([
      'newer-action123',
      'different-action123',
    ]);
  });
});
