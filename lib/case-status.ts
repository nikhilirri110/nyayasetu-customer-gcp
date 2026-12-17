/**
 * Case status: the single source of truth for the status list and its
 * badge color, used by the status quick-switch, the grouped view, and the
 * case-detail page. Matches the PocketBase `cases.status` select field
 * exactly (a real, enforced enum on the backend, confirmed via its live
 * schema) — the frontend previously offered "On Hold" and "Pending", which
 * the backend has never accepted (it only allows Open/Closed/Hold), so any
 * attempt to set either failed with a 400. Keep these two in sync.
 */

export const STATUS_OPTIONS = ["Open", "Closed", "Hold"] as const;

export type CaseStatus = (typeof STATUS_OPTIONS)[number];

export type BadgeVariant = "default" | "secondary" | "outline";

export function getStatusBadgeVariant(status?: string): BadgeVariant {
  switch (status?.toLowerCase()) {
    case "open":
      return "default";
    case "closed":
      return "secondary";
    default:
      return "outline";
  }
}

/**
 * A small solid-color dot per status, distinct even where the badge variant
 * collapses several statuses into the same "outline" look — used next to
 * section headers in the grouped view so each pipeline stage reads at a
 * glance, not just by its label.
 */
export function getStatusDotClassName(status?: string): string {
  switch (status?.toLowerCase()) {
    case "open":
      return "bg-primary";
    case "closed":
      return "bg-muted-foreground";
    case "hold":
      return "bg-amber-500";
    default:
      return "bg-muted-foreground";
  }
}
