import { describe, it, expect } from 'vitest';
import {
  actionRequired,
  badgeCount,
  byNewest,
  dismissable,
  isAcknowledged,
  isRead,
  type NotificationRecord,
} from '@/lib/notifications/notification-selectors';

function n(over: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: Math.random().toString(36).slice(2),
    type: 'doc_mention',
    title: 'Something happened',
    body: 'Details',
    created: '2026-08-04T10:00:00.000Z',
    ...over,
  };
}

describe('date-ish field handling', () => {
  it("treats PocketBase's empty-string dates as unset", () => {
    // PocketBase stores a blank date as '', not null. A plain truthiness check
    // is right here, but '  ' would slip through a naive one.
    expect(isRead(n({ readAt: '' }))).toBe(false);
    expect(isRead(n({ readAt: '   ' }))).toBe(false);
    expect(isRead(n({ readAt: undefined }))).toBe(false);
    expect(isRead(n({ readAt: '2026-08-04T10:00:00.000Z' }))).toBe(true);
    expect(isAcknowledged(n({ acknowledgedAt: '' }))).toBe(false);
    expect(isAcknowledged(n({ acknowledgedAt: '2026-08-04T10:00:00.000Z' }))).toBe(true);
  });
});

describe('actionRequired / dismissable partition', () => {
  it('pins unacknowledged mandatory notices and leaves the rest dismissable', () => {
    const mandatory = n({ mandatory: true, type: 'connector_revoked' });
    const ordinary = n();
    const items = [mandatory, ordinary];

    expect(actionRequired(items)).toEqual([mandatory]);
    expect(dismissable(items)).toEqual([ordinary]);
  });

  it('moves an acknowledged mandatory notice into the ordinary list, not out of sight', () => {
    // The user should still be able to find what they acknowledged.
    const acked = n({ mandatory: true, acknowledgedAt: '2026-08-04T11:00:00.000Z' });
    expect(actionRequired([acked])).toEqual([]);
    expect(dismissable([acked])).toEqual([acked]);
  });

  it('partitions every item exactly once', () => {
    const items = [
      n({ mandatory: true }),
      n({ mandatory: true, acknowledgedAt: '2026-08-04T11:00:00.000Z' }),
      n(),
      n({ readAt: '2026-08-04T11:00:00.000Z' }),
    ];
    expect(actionRequired(items).length + dismissable(items).length).toBe(items.length);
  });
});

describe('badgeCount', () => {
  it('counts unread ordinary notices', () => {
    expect(badgeCount([n(), n({ readAt: '2026-08-04T11:00:00.000Z' })])).toBe(1);
  });

  it('keeps counting a mandatory notice that was read but not acknowledged', () => {
    // Opening the panel marks ordinary items read. A mandatory item must NOT
    // stop nagging just because it was seen — seeing "reconnect Gmail" is not
    // the same as dealing with it.
    const seenButNotActioned = n({ mandatory: true, readAt: '2026-08-04T11:00:00.000Z' });
    expect(badgeCount([seenButNotActioned])).toBe(1);
  });

  it('stops counting once the mandatory notice is acknowledged', () => {
    expect(badgeCount([n({ mandatory: true, acknowledgedAt: '2026-08-04T11:00:00.000Z' })])).toBe(0);
  });

  it('is zero for an empty inbox', () => {
    expect(badgeCount([])).toBe(0);
  });
});

describe('byNewest', () => {
  it('sorts newest first', () => {
    const older = n({ created: '2026-08-01T10:00:00.000Z' });
    const newer = n({ created: '2026-08-04T10:00:00.000Z' });
    expect([older, newer].sort(byNewest)).toEqual([newer, older]);
  });

  it('does not throw or produce NaN ordering on a missing timestamp', () => {
    const dated = n({ created: '2026-08-04T10:00:00.000Z' });
    const undatedRecord = n({ created: undefined });
    const sorted = [undatedRecord, dated].sort(byNewest);
    expect(sorted).toHaveLength(2);
    expect(sorted).toContain(dated);
  });
});
