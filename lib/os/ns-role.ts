// Nyaya Setu (v5-India): one image runs as the super admin console or as one
// firm's private instance, picked by NS_ROLE at run time. Unset: the shared site.
export type NsRole = 'console' | 'instance' | 'off';

export function nsRole(): NsRole {
  const r = (process.env.NS_ROLE || '').trim().toLowerCase();
  return r === 'console' || r === 'instance' ? r : 'off';
}
