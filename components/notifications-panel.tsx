"use client"

/**
 * The notification inbox, opened from the sidebar footer.
 *
 * Two sections with different contracts:
 *  - Action required — mandatory notices, pinned at the top. No dismiss `×`;
 *    the user must click "Got it". Opening the panel does NOT clear them.
 *  - Earlier — everything else, each dismissable, marked read on open.
 */

import * as React from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, Bell, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  SidebarMenuButton,
  useSidebar,
} from "@/components/ui/sidebar"
import { useNotifications } from "@/hooks/use-notifications"
import type { NotificationRecord } from "@/lib/notifications/notification-selectors"
import { cn } from "@/lib/utils"

/** "3 minutes ago" without pulling in a date library for one line of UI. */
function relativeTime(iso: string | undefined): string {
  const t = Date.parse(iso ?? "")
  if (!Number.isFinite(t)) return ""
  const seconds = Math.max(0, Math.floor((Date.now() - t) / 1000))
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days}d ago` : new Date(t).toLocaleDateString()
}

/** The label for a mandatory notice's primary action, by notification type. */
function actionLabel(type: string): string {
  return type === "connector_revoked" ? "Reconnect" : "Open"
}

function ActionRequiredCard({
  notification,
  onAcknowledge,
  onNavigate,
}: {
  notification: NotificationRecord
  onAcknowledge: () => void
  onNavigate: (link: string) => void
}) {
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium leading-tight">{notification.title}</div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{notification.body}</p>
          <div className="mt-2.5 flex items-center gap-2">
            {notification.link ? (
              <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => onNavigate(notification.link!)}>
                {actionLabel(notification.type)}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={onAcknowledge}>
              Got it
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function DismissableRow({
  notification,
  onDismiss,
  onNavigate,
}: {
  notification: NotificationRecord
  onDismiss: () => void
  onNavigate: (link: string) => void
}) {
  const unread = !notification.readAt
  return (
    <div className="group flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-muted/60">
      <span
        className={cn(
          "mt-1.5 size-1.5 shrink-0 rounded-full",
          unread ? "bg-primary" : "bg-transparent"
        )}
        aria-hidden
      />
      <button
        type="button"
        className="min-w-0 flex-1 text-left"
        onClick={() => notification.link && onNavigate(notification.link)}
      >
        <div className="truncate text-sm leading-tight">{notification.title}</div>
        <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{notification.body}</p>
        <span className="mt-0.5 block text-[10px] text-muted-foreground/70">
          {relativeTime(notification.created)}
        </span>
      </button>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
        className="mt-0.5 shrink-0 rounded p-1 text-muted-foreground/60 opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

export function NotificationsPanel() {
  const router = useRouter()
  const { isMobile, state } = useSidebar()
  const [open, setOpen] = React.useState(false)
  const { actionRequired, dismissable, badgeCount, acknowledge, dismiss, clearAll, markVisibleRead, loading } =
    useNotifications()

  // Mark ordinary notices read on open. Deliberately not in a layout effect —
  // it writes to PocketBase, and the panel should paint first.
  React.useEffect(() => {
    if (open) void markVisibleRead()
    // markVisibleRead changes identity with `items`; re-running on every list
    // change would re-mark rows that arrived while the panel sat open, which is
    // the behaviour we want anyway.
  }, [open, markVisibleRead])

  const navigate = React.useCallback(
    (link: string) => {
      setOpen(false)
      router.push(link)
    },
    [router]
  )

  const empty = !loading && !actionRequired.length && !dismissable.length

  const trigger = (
    <SidebarMenuButton
      tooltip="Notifications"
      className="text-sidebar-foreground/70 hover:text-sidebar-foreground"
    >
      <span className="relative flex size-4 shrink-0 items-center justify-center">
        <Bell className="size-4" />
        {badgeCount > 0 ? (
          <span
            className="absolute -right-1.5 -top-1.5 flex min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold leading-[14px] text-primary-foreground"
            aria-hidden
          >
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        ) : null}
      </span>
      <span>Notifications</span>
      {badgeCount > 0 ? (
        <span className="sr-only">{badgeCount} unread notifications</span>
      ) : null}
    </SidebarMenuButton>
  )

  const clearAllButton = dismissable.length ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-6 px-1.5 text-xs text-muted-foreground hover:text-foreground"
      onClick={() => void clearAll()}
    >
      Clear all
    </Button>
  ) : null

  const list = (
    <div className={cn("overflow-y-auto p-2", isMobile ? "max-h-[65vh]" : "max-h-[min(26rem,70vh)]")}>
      {loading ? (
        <p className="px-2 py-6 text-center text-xs text-muted-foreground">Loading…</p>
      ) : empty ? (
        <p className="px-2 py-8 text-center text-xs text-muted-foreground">You&apos;re all caught up.</p>
      ) : (
        <>
          {actionRequired.length ? (
            <div className="mb-2 space-y-2">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Action required
              </div>
              {actionRequired.map((n) => (
                <ActionRequiredCard
                  key={n.id}
                  notification={n}
                  onAcknowledge={() => void acknowledge(n.id)}
                  onNavigate={navigate}
                />
              ))}
            </div>
          ) : null}

          {dismissable.length ? (
            <div>
              {actionRequired.length ? (
                <div className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Earlier
                </div>
              ) : null}
              {dismissable.map((n) => (
                <DismissableRow
                  key={n.id}
                  notification={n}
                  onDismiss={() => void dismiss(n.id)}
                  onNavigate={navigate}
                />
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  )

  // Mobile: a swipe-to-dismiss bottom sheet that takes over most of the
  // screen, instead of a tiny popover that's fiddly to hit and read on a
  // phone. Desktop keeps the anchored popover.
  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent className="data-[vaul-drawer-direction=bottom]:max-h-[85vh]">
          <div className="flex items-center justify-between gap-2 border-b px-4 pb-3">
            <DrawerTitle asChild>
              <div className="text-sm font-semibold">Notifications</div>
            </DrawerTitle>
            {clearAllButton}
          </div>
          {list}
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="right"
        align={state === "collapsed" ? "center" : "end"}
        sideOffset={8}
        collisionPadding={12}
        className="w-[22rem] max-w-[calc(100vw-1.5rem)] p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div className="text-sm font-semibold">Notifications</div>
          {clearAllButton}
        </div>
        {list}
      </PopoverContent>
    </Popover>
  )
}
