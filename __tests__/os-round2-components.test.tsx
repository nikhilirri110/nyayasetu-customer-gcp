import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/os/pb', () => ({ pb: () => ({ authStore: { token: 't', isValid: true, record: null, onChange: () => () => {} }, collection: () => ({}) }), osApi: vi.fn(), currentUser: () => null }));

import { AckPanel } from '@/components/os/acks/ack-sheet';
import { IdentityForm } from '@/components/os/identity/identity-form';
import { ACK_TEXT } from '@/components/os/acks/ack';

describe('acknowledgement sheet', () => {
  const payload = {
    site: 'efiling.tshc.gov.in',
    action: 'Submit the writ petition',
    fields: { case_type: 'WP', petitioner: 'Ravi Kumar' },
    documents: [{ name: 'Writ petition.pdf', pages: 12, size: 512000, source: 's1' }],
    fee: 250,
    screenshot: 'https://example.test/shot.jpg',
  };

  it('shows site, action, fields, documents with previews, fee, screenshot and the exact text', () => {
    const out = renderToStaticMarkup(<AckPanel kind="portal_submit" payload={payload} matter="m1" onGiven={() => {}} onCancel={() => {}} />);
    expect(out).toContain('efiling.tshc.gov.in');
    expect(out).toContain('Submit a form');
    expect(out).toContain('Submit the writ petition');
    expect(out).toContain('Case type');
    expect(out).toContain('Ravi Kumar');
    expect(out).toContain('Writ petition.pdf · 12 pages · 500 KB');
    expect(out).toContain('href="/matters/m1?tab=documents&amp;doc=s1"');
    expect(out).toContain('₹250');
    expect(out).toContain('src="https://example.test/shot.jpg"');
    expect(out).toContain(ACK_TEXT);
    expect(out).toMatch(/type="checkbox"/);
    // Proceed stays off until the box is ticked; Cancel is always there.
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Proceed<\/button>/);
    expect(out).toContain('>Cancel</button>');
  });

  it('shows an acknowledgement already given read only, without the box', () => {
    const out = renderToStaticMarkup(<AckPanel kind="no_appeal" payload={{ action: 'Stop the appeal reminders' }} given={{ at: '2026-10-20 10:00:00Z', by: 'Hemanth', status: 'used' }} onGiven={() => {}} onCancel={() => {}} />);
    expect(out).toContain('Do not appeal');
    expect(out).toContain('by Hemanth');
    expect(out).toContain('Nyaya Setu has carried it out.');
    expect(out).not.toContain('Proceed');
    expect(out).not.toContain(ACK_TEXT);
  });
});

describe('identity form', () => {
  it('offers spellings from the profile name and the identity fields', () => {
    const out = renderToStaticMarkup(<IdentityForm user={{ id: 'u1', name: 'Hemanth Kumar T', causelist_names: [] } as any} />);
    expect(out).toContain('Name as printed on cause lists');
    expect(out).toContain('T. Hemanth Kumar');
    expect(out).toContain('T.H. Kumar');
    expect(out).toContain('Bar Council enrolment number');
    expect(out).toContain('Telangana High Court advocate code');
    expect(out).toContain('Courts I practise in');
    expect(out).toContain('Mobile number for court portals');
    expect(out).not.toMatch(/\u2014/);
  });
});
