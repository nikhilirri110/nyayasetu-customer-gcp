import { describe, it, expect } from 'vitest';
import { effectiveCaseCollaboration } from '@/lib/collaboration-access';
import { hasPermission } from '@/lib/collaboration-access';

/**
 * Every module's create button is gated on `hasPermission(...)`, which reads the
 * case record loaded by CollaborationProvider. That record was null while the
 * /members fetch was in flight, whenever it failed, and whenever a response for
 * a previously-selected case landed last — so the buttons silently disappeared.
 *
 * The cases list already carries the caller's effective role (`membershipRole`
 * from /api/cases), so permissions can be resolved from the selected case
 * itself and only refined by the /members response.
 */
describe('effectiveCaseCollaboration', () => {
  const ownedCase = { id: 'case1', name: 'Owned', lawyerId: 'user1' };
  const sharedCase = { id: 'case2', name: 'Shared', lawyerId: 'other', membershipRole: 'admin' as const };

  it('falls back to the selected case while /members is still loading', () => {
    const resolved = effectiveCaseCollaboration(ownedCase, null);
    expect(resolved?.id).toBe('case1');
    expect(hasPermission(resolved, 'canUploadDocuments', 'user1')).toBe(true);
  });

  it('keeps collaborator permissions when the /members fetch fails', () => {
    const resolved = effectiveCaseCollaboration(sharedCase, null);
    expect(hasPermission(resolved, 'canUploadDocuments', 'user1')).toBe(true);
    // ...but still only the role it actually holds — admin is not the owner.
    expect(hasPermission(resolved, 'canDeleteCase', 'user1')).toBe(false);
  });

  it('prefers the fetched record once it arrives for the same case', () => {
    const fetched = { id: 'case2', name: 'Shared', lawyerId: 'other', membershipRole: 'view' as const };
    const resolved = effectiveCaseCollaboration(sharedCase, fetched);
    expect(resolved?.membershipRole).toBe('view');
    expect(hasPermission(resolved, 'canUploadDocuments', 'user1')).toBe(false);
  });

  it('ignores a stale response belonging to a different case', () => {
    const stale = { id: 'case9', name: 'Other', lawyerId: 'nobody', membershipRole: null };
    const resolved = effectiveCaseCollaboration(ownedCase, stale);
    expect(resolved?.id).toBe('case1');
    expect(hasPermission(resolved, 'canUploadDocuments', 'user1')).toBe(true);
  });

  it('grants nothing when no case is selected', () => {
    expect(effectiveCaseCollaboration(null, null)).toBeNull();
    expect(hasPermission(null, 'canUploadDocuments', 'user1')).toBe(false);
  });

  it('grants nothing for a placeholder case with no known role', () => {
    // The case-restoration placeholder carries only an id — it must not be
    // mistaken for "no access confirmed", nor grant access it cannot prove.
    const placeholder = { id: 'case3', name: 'Loading...' };
    expect(hasPermission(effectiveCaseCollaboration(placeholder, null), 'canUploadDocuments', 'user1')).toBe(false);
  });
});
