'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import pb from '@/lib/pocketbase';
import { caseApiRequest } from '@/lib/case-api';
import { useCase, type Case } from '@/components/case-context';
import { useUser } from '@/components/user-context';

const COLLABORATION_NOTIFY_KEY = 'lisa:settings:notify:collaboration';
const VAULT_NOTIFY_KEY = 'lisa:settings:notify:vault';
const FOREGROUND_TOASTS_KEY = 'lisa:settings:notify:foregroundToasts';
const ACKNOWLEDGED_NOTIFICATIONS_KEY = 'lisa:notifications:acknowledged';
const MAX_ACKNOWLEDGED_NOTIFICATIONS = 500;

type RealtimeEvent<T extends Record<string, unknown>> = {
  action: string;
  record: T;
};

type CaseRecord = Case & Record<string, unknown>;
type DocumentRecord = {
  id?: string;
  name?: string;
  caseId?: string | { id?: string };
  uploadedBy?: string | { id?: string };
  fileType?: string;
};
type NotificationRecord = {
  id?: string;
  type?: string;
  title?: string;
  body?: string;
  link?: string;
  caseId?: string;
};

type VaultBatch = {
  caseName: string;
  eventIds: Set<string>;
  names: string[];
  link: string;
  timer: ReturnType<typeof setTimeout>;
};

function settingEnabled(key: string, defaultValue = true) {
  if (typeof window === 'undefined') return defaultValue;
  const stored = window.localStorage.getItem(key);
  return stored == null ? defaultValue : stored === 'true';
}

function acknowledgedStorageKey(userId: string) {
  return `${ACKNOWLEDGED_NOTIFICATIONS_KEY}:${userId}`;
}

function acknowledgedNotificationIds(userId: string) {
  if (typeof window === 'undefined') return new Set<string>();

  try {
    const stored = window.localStorage.getItem(acknowledgedStorageKey(userId));
    const parsed = stored ? JSON.parse(stored) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []);
  } catch {
    return new Set<string>();
  }
}

function acknowledgeNotifications(userId: string, eventIds: Iterable<string>) {
  if (typeof window === 'undefined') return;

  const acknowledged = acknowledgedNotificationIds(userId);
  for (const eventId of eventIds) acknowledged.add(eventId);

  const retained = Array.from(acknowledged).slice(-MAX_ACKNOWLEDGED_NOTIFICATIONS);
  window.localStorage.setItem(acknowledgedStorageKey(userId), JSON.stringify(retained));
}

function wasNotificationAcknowledged(userId: string, eventId: string) {
  return acknowledgedNotificationIds(userId).has(eventId);
}

function relationId(value: unknown) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' ? id : '';
  }
  return '';
}

function caseName(record: Partial<Case> | undefined) {
  return record?.name || record?.clientName || 'Untitled case';
}

function caseRoleForUser(record: Partial<Case>, userId: string) {
  if (relationId(record.lawyerId) === userId) return 'owner';
  return record.membershipRole || null;
}

function notifyUser(title: string, body: string, link: string, tag: string) {
  if (settingEnabled(FOREGROUND_TOASTS_KEY, true)) {
    toast(title, { description: body });
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const notification = new Notification(title, {
    body,
    tag,
    data: { link },
  });

  notification.onclick = () => {
    window.focus();
    window.location.href = link;
    notification.close();
  };
}

function notifyUserOnce(userId: string, eventId: string, title: string, body: string, link: string, tag: string) {
  if (wasNotificationAcknowledged(userId, eventId)) return false;

  // Recording before display also prevents duplicate realtime callbacks from
  // showing the same event twice in one browser session.
  acknowledgeNotifications(userId, [eventId]);
  notifyUser(title, body, link, tag);
  return true;
}

export function RealtimeNotifications() {
  const { user } = useUser();
  const { cases, loading: casesLoading, refreshCases } = useCase();
  const knownCaseIdsRef = useRef<Set<string>>(new Set());
  const knownRolesRef = useRef<Map<string, string>>(new Map());
  const caseNamesRef = useRef<Map<string, string>>(new Map());
  const accessibleCaseIdsRef = useRef<Set<string>>(new Set());
  const initializedCasesRef = useRef(false);
  const caseLoadStartedRef = useRef(false);
  const vaultBatchesRef = useRef<Map<string, VaultBatch>>(new Map());

  useEffect(() => {
    if (!user?.id) return;

    if (casesLoading) {
      caseLoadStartedRef.current = true;
      return;
    }

    // The provider begins with an empty array. Wait for its initial fetch to
    // finish before using the current cases as the notification baseline.
    if (!initializedCasesRef.current && !caseLoadStartedRef.current && cases.length === 0) return;

    const nextCaseIds = new Set<string>();
    const nextRoles = new Map<string, string>();
    const nextCaseNames = new Map<string, string>();

    for (const item of cases) {
      nextCaseIds.add(item.id);
      nextCaseNames.set(item.id, caseName(item));

      const role = caseRoleForUser(item, user.id);
      if (role) nextRoles.set(item.id, role);
    }

    if (!initializedCasesRef.current) {
      knownCaseIdsRef.current = nextCaseIds;
      knownRolesRef.current = nextRoles;
      initializedCasesRef.current = true;
    } else if (settingEnabled(COLLABORATION_NOTIFY_KEY, true)) {
      for (const item of cases) {
        const role = nextRoles.get(item.id);
        if (!role || role === 'owner') continue;
        if (!knownCaseIdsRef.current.has(item.id)) {
          notifyUserOnce(
            user.id,
            `case-shared:${item.id}:${role}:${item.updated || 'unknown'}`,
            'New shared case',
            `You now have ${role} access to ${caseName(item)}.`,
            `/dashboard/${item.id}/vault`,
            `case-shared-${item.id}`
          );
        }
      }
      knownCaseIdsRef.current = nextCaseIds;
      knownRolesRef.current = nextRoles;
    } else {
      knownCaseIdsRef.current = nextCaseIds;
      knownRolesRef.current = nextRoles;
    }

    accessibleCaseIdsRef.current = nextCaseIds;
    caseNamesRef.current = nextCaseNames;
  }, [cases, casesLoading, user?.id]);

  useEffect(() => {
    if (!user?.id || !pb.authStore.isValid) return;

    let cancelled = false;
    let unsubscribeCases: (() => void) | undefined;
    let unsubscribeDocuments: (() => void) | undefined;
    let unsubscribeNotifications: (() => void) | undefined;

    const flushVaultBatch = (caseId: string) => {
      const batch = vaultBatchesRef.current.get(caseId);
      if (!batch) return;

      vaultBatchesRef.current.delete(caseId);
      if (!settingEnabled(VAULT_NOTIFY_KEY, true)) return;

      const unacknowledgedEventIds = Array.from(batch.eventIds).filter(
        (eventId) => !wasNotificationAcknowledged(user.id, eventId)
      );
      if (unacknowledgedEventIds.length === 0) return;

      acknowledgeNotifications(user.id, unacknowledgedEventIds);

      if (batch.names.length === 1) {
        notifyUser(
          'New vault item',
          `${batch.names[0]} was added to ${batch.caseName}.`,
          batch.link,
          `vault-item-${caseId}-${batch.names[0]}`
        );
        return;
      }

      notifyUser(
        'New vault items',
        `${batch.names.length} items were added to ${batch.caseName}.`,
        `/dashboard/${caseId}/vault`,
        `vault-items-${caseId}`
      );
    };

    const queueVaultNotification = (caseId: string, documentId: string, name: string, link: string) => {
      const eventId = `vault-item:${documentId}`;
      if (wasNotificationAcknowledged(user.id, eventId)) return;

      const existing = vaultBatchesRef.current.get(caseId);
      if (existing) {
        if (existing.eventIds.has(eventId)) return;
        clearTimeout(existing.timer);
        existing.eventIds.add(eventId);
        existing.names.push(name);
        existing.link = link;
        existing.timer = setTimeout(() => flushVaultBatch(caseId), 1500);
        return;
      }

      vaultBatchesRef.current.set(caseId, {
        caseName: caseNamesRef.current.get(caseId) || 'a case vault',
        eventIds: new Set([eventId]),
        names: [name],
        link,
        timer: setTimeout(() => flushVaultBatch(caseId), 1500),
      });
    };

    pb.collection('cases')
      .subscribe('*', async (event: RealtimeEvent<CaseRecord>) => {
        if (cancelled || !event.record?.id) return;

        if (event.action === 'delete') {
          knownCaseIdsRef.current.delete(event.record.id);
          knownRolesRef.current.delete(event.record.id);
          caseNamesRef.current.delete(event.record.id);
          accessibleCaseIdsRef.current.delete(event.record.id);
          return;
        }

        const id = event.record.id;
        const role = caseRoleForUser(event.record, user.id) || knownRolesRef.current.get(id) || null;
        const name = caseName(event.record);
        const previousRole = knownRolesRef.current.get(id);
        const wasKnown = knownCaseIdsRef.current.has(id);

        if (!role) {
          knownCaseIdsRef.current.delete(id);
          knownRolesRef.current.delete(id);
          caseNamesRef.current.delete(id);
          accessibleCaseIdsRef.current.delete(id);
          refreshCases().catch((error) => console.error('Failed to refresh cases after collaboration change:', error));
          return;
        }

        knownCaseIdsRef.current.add(id);
        knownRolesRef.current.set(id, role);
        caseNamesRef.current.set(id, name);
        accessibleCaseIdsRef.current.add(id);

        if (role !== 'owner' && settingEnabled(COLLABORATION_NOTIFY_KEY, true)) {
          if (!wasKnown) {
            notifyUserOnce(
              user.id,
              `case-shared:${id}:${role}:${event.record.updated || 'unknown'}`,
              'New shared case',
              `You now have ${role} access to ${name}.`,
              `/dashboard/${id}/vault`,
              `case-shared-${id}`
            );
          } else if (previousRole && previousRole !== role) {
            notifyUserOnce(
              user.id,
              `case-role:${id}:${role}:${event.record.updated || 'unknown'}`,
              'Case access updated',
              `Your access to ${name} is now ${role}.`,
              `/dashboard/${id}/vault`,
              `case-role-${id}`
            );
          }
        }

        refreshCases().catch((error) => console.error('Failed to refresh cases after collaboration change:', error));
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else unsubscribeCases = unsubscribe;
      })
      .catch((error) => console.error('Failed to subscribe to case notifications:', error));

    pb.collection('notifications')
      .subscribe('*', (event: RealtimeEvent<NotificationRecord>) => {
        if (cancelled || event.action !== 'create' || event.record.type !== 'case_membership') return;
        const eventId = event.record.id;
        if (eventId && settingEnabled(COLLABORATION_NOTIFY_KEY, true)) {
          notifyUserOnce(
            user.id,
            `case-membership:${eventId}`,
            event.record.title || 'Case access updated',
            event.record.body || 'Your access to a case changed.',
            event.record.link || '/dashboard',
            `case-membership-${event.record.caseId || eventId}`,
          );
        }
        refreshCases().catch((error) => console.error('Failed to refresh cases after membership change:', error));
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else unsubscribeNotifications = unsubscribe;
      })
      .catch((error) => console.error('Failed to subscribe to membership notifications:', error));

    pb.collection('documents')
      .subscribe('*', async (event: RealtimeEvent<DocumentRecord>) => {
        if (cancelled || event.action !== 'create') return;

        const record = event.record;
        const documentId = record?.id;
        const documentCaseId = relationId(record?.caseId);
        if (!documentId || !documentCaseId) return;
        if (relationId(record?.uploadedBy) === user.id) return;

        if (!accessibleCaseIdsRef.current.has(documentCaseId)) {
          try {
            const { case: visibleCase } = await caseApiRequest<{ case: CaseRecord }>(
              `/api/cases/${documentCaseId}`,
            );
            const role = caseRoleForUser(visibleCase, user.id);
            if (!role) return;

            accessibleCaseIdsRef.current.add(documentCaseId);
            knownCaseIdsRef.current.add(documentCaseId);
            knownRolesRef.current.set(documentCaseId, role);
            caseNamesRef.current.set(documentCaseId, caseName(visibleCase));
          } catch (error) {
            console.error('Failed to verify vault notification access:', error);
            return;
          }
        }

        const name = record.name || (record.fileType === 'folder' ? 'A folder' : 'A document');
        queueVaultNotification(
          documentCaseId,
          documentId,
          name,
          `/dashboard/${documentCaseId}/vault?file=${documentId}`
        );
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else unsubscribeDocuments = unsubscribe;
      })
      .catch((error) => console.error('Failed to subscribe to vault notifications:', error));

    return () => {
      cancelled = true;
      unsubscribeCases?.();
      unsubscribeDocuments?.();
      unsubscribeNotifications?.();
      for (const batch of vaultBatchesRef.current.values()) {
        clearTimeout(batch.timer);
      }
      vaultBatchesRef.current.clear();
    };
  }, [refreshCases, user?.id]);

  return null;
}
