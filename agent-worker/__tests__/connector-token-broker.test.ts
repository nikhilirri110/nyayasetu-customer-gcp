import { describe, expect, it } from 'vitest';
import { connectorIdFor } from '../src/connectors/token-broker.js';

describe('connector selection', () => {
  it('maps Google operations to the least matching connected provider', () => {
    expect(connectorIdFor('google', 'email_read')).toBe('gmail');
    expect(connectorIdFor('google', 'calendar_list')).toBe('google_calendar');
    expect(connectorIdFor('google', 'file_read')).toBe('google_drive');
    expect(connectorIdFor('google', 'spreadsheet_update')).toBe('google_sheets');
    expect(connectorIdFor('google', 'meeting_create')).toBe('google_meet');
  });

  it('maps Microsoft operations to the matching Graph connector', () => {
    expect(connectorIdFor('microsoft', 'email_send')).toBe('outlook_mail');
    expect(connectorIdFor('microsoft', 'calendar_create')).toBe('outlook_calendar');
    expect(connectorIdFor('microsoft', 'file_search')).toBe('microsoft_files');
    expect(connectorIdFor('microsoft', 'teams_read')).toBe('teams_messages');
  });

  it('maps DocuSign operations only to the DocuSign connector', () => {
    expect(connectorIdFor('docusign', 'docusign_create_draft')).toBe('docusign');
    expect(connectorIdFor('docusign', 'docusign_send_approved_draft')).toBe('docusign');
    expect(connectorIdFor('docusign', 'docusign_get_envelope_status')).toBe('docusign');
  });

  it('rejects provider-operation mismatches', () => {
    expect(() => connectorIdFor('google', 'teams_read')).toThrow();
    expect(() => connectorIdFor('google', 'docusign_create_draft')).toThrow();
    expect(() => connectorIdFor('microsoft', 'docusign_create_draft')).toThrow();
    expect(() => connectorIdFor('docusign', 'email_send')).toThrow();
  });
});
