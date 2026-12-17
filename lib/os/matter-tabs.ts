// The matter cockpit's tabs, in order. Plain module so server code (the /m deep
// link mapper) can read the list; components/os/matter/nav.ts re-exports it.
export const TABS = ['overview', 'journey', 'court', 'notes', 'plan', 'issues', 'documents', 'graph', 'review', 'work', 'lisa', 'browser', 'activity'] as const;
export type Tab = (typeof TABS)[number];

/** Names a link may use for a tab that lives inside another ("closing" is a section of Court and tasks). */
export const TAB_ALIASES: Record<string, { tab: Tab; section: string }> = { closing: { tab: 'court', section: 'closing' } };
