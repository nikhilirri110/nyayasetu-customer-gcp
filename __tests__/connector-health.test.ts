import { describe, it, expect } from 'vitest';
import { isGrantRevoked, needsProbe, connectorDedupeKey, connectorLabel } from '@/lib/connectors/connector-health';

// Real error bodies, so a vendor wording change surfaces here rather than as a
// user who is never told their connector is dead.
const GOOGLE_REVOKED = 'Google token refresh failed: 400 {"error":"invalid_grant","error_description":"Token has been expired or revoked."}';
const MS_INACTIVE = "AADSTS700082: The refresh token has expired due to inactivity.";
const MS_PASSWORD_CHANGED = 'AADSTS50173: The provided grant has expired due to it being revoked.';
const MS_CONSENT_REVOKED = 'AADSTS65001: The user or administrator has not consented to use the application.';

describe('isGrantRevoked', () => {
  it('flags a revoked or expired grant from either vendor', () => {
    expect(isGrantRevoked(GOOGLE_REVOKED)).toBe(true);
    expect(isGrantRevoked(MS_INACTIVE)).toBe(true);
    expect(isGrantRevoked(MS_PASSWORD_CHANGED)).toBe(true);
    expect(isGrantRevoked(MS_CONSENT_REVOKED)).toBe(true);
  });

  it('ignores transient failures, which the user cannot fix by reconnecting', () => {
    expect(isGrantRevoked('Google token refresh failed: 500 Internal Server Error')).toBe(false);
    expect(isGrantRevoked('fetch failed: ETIMEDOUT')).toBe(false);
    expect(isGrantRevoked('socket hang up')).toBe(false);
    expect(isGrantRevoked('Google token refresh failed: 429 rate limited')).toBe(false);
  });

  it('does NOT flag invalid_client — that is our misconfiguration, not their grant', () => {
    // Telling every user to reconnect because we shipped a bad client secret
    // would be a mass false alarm that no amount of reconnecting resolves.
    expect(isGrantRevoked('{"error":"invalid_client","error_description":"The OAuth client was not found."}')).toBe(false);
  });

  it('treats empty and missing messages as not revoked', () => {
    expect(isGrantRevoked('')).toBe(false);
    expect(isGrantRevoked(undefined)).toBe(false);
    expect(isGrantRevoked(null)).toBe(false);
  });
});

describe('needsProbe', () => {
  const now = Date.parse('2026-08-04T12:00:00.000Z');

  it('skips a token that is still valid — refreshing it would teach us nothing', () => {
    expect(needsProbe('2026-08-04T13:00:00.000Z', now)).toBe(false);
  });

  it('probes an expired token', () => {
    expect(needsProbe('2026-08-04T11:00:00.000Z', now)).toBe(true);
  });

  it('probes when the expiry is unparseable, rather than assuming health', () => {
    expect(needsProbe(undefined, now)).toBe(true);
    expect(needsProbe('', now)).toBe(true);
    expect(needsProbe('not a date', now)).toBe(true);
  });
});

describe('connector identity helpers', () => {
  it('keys dedupe per provider so one dead connector cannot mask another', () => {
    expect(connectorDedupeKey('gmail')).toBe('connector_revoked:gmail');
    expect(connectorDedupeKey('outlook_mail')).not.toBe(connectorDedupeKey('gmail'));
  });

  it('labels every provider the settings panel can show', () => {
    expect(connectorLabel('gmail')).toBe('Gmail');
    expect(connectorLabel('teams_messages')).toBe('Teams Messages');
    expect(connectorLabel('microsoft_files')).toBe('OneDrive & SharePoint');
    expect(connectorLabel('docusign')).toBe('DocuSign');
  });

  it('falls back to the raw id rather than rendering "undefined" to the user', () => {
    expect(connectorLabel('some_future_provider')).toBe('some_future_provider');
  });
});
