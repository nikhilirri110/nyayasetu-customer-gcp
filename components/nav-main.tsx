"use client"

import * as React from "react"
import { ChevronRight, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  SidebarGroup,
  SidebarMenuAction,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar"

export function NavMain({
  items,
  onRequiresCaseClick,
}: {
  items: {
    title: string
    url: string
    icon: LucideIcon
    isActive?: boolean
    external?: boolean
    /** Optional hover action on the row (e.g. Files → open the quick drawer). */
    trailingAction?: { icon: LucideIcon; label: string; onClick: () => void }
    /** This section is case-scoped and no case is selected — clicking it opens
     *  the case-selection dialog (via onRequiresCaseClick) instead of navigating. */
    requiresCase?: boolean
    /** Path segment to navigate to (under the chosen case) once one is picked. */
    section?: string
    items?: {
      title: string
      url: string
      icon?: LucideIcon
      external?: boolean
    }[]
  }[]
  /** Called with an item's `section` when a case-required item is clicked with no case selected. */
  onRequiresCaseClick?: (section: string) => void
}) {
  const pathname = usePathname()
  // While the Settings modal is intercepting navigation, the URL bar reads
  // /dashboard/settings but the real page stays mounted underneath — keep
  // highlighting that real page's nav item instead of clearing it. Derived
  // straight from the pathname string during render (not an effect, which
  // would fire a render late and flash the highlight off first).
  const lastPathnameRef = React.useRef(pathname)
  if (pathname !== "/dashboard/settings") lastPathnameRef.current = pathname
  const effectivePathname = pathname === "/dashboard/settings" ? lastPathnameRef.current : pathname

  const isItemActive = React.useCallback((url: string) => {
    if (!effectivePathname || !url || url === "#") return false
    return effectivePathname === url || effectivePathname.startsWith(url + "/")
  }, [effectivePathname])

  const hasGroupChildren = (item: { items?: unknown[] }) => Boolean(item.items?.length)

  // A group item with children is a collapsible organizer — not a link.
  // Check if any sub-item is active so the group opens by default.
  const isGroupActive = React.useCallback((item: { items?: { url: string }[] }) => {
    return item.items?.some((sub) => isItemActive(sub.url)) ?? false
  }, [isItemActive])

  return (
    <SidebarGroup className="px-3 pt-3 group-data-[collapsible=icon]:px-2">
      <SidebarGroupLabel className="px-2 text-[11px] font-medium uppercase tracking-wider text-sidebar-foreground/50">
        Workspace
      </SidebarGroupLabel>
      <SidebarMenu className="mt-1 gap-0.5 group-data-[collapsible=icon]:mt-1">
        {items.map((item) =>
          hasGroupChildren(item) ? (
            // Group item — collapsible toggle, not a link
            <Collapsible
              key={item.title}
              defaultOpen={isGroupActive(item)}
              className="group/collapsible"
            >
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={isGroupActive(item)}
                    className="h-9 gap-2.5 font-normal text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-primary data-[active=true]:font-medium"
                  >
                    <item.icon className="size-[18px] shrink-0" />
                    <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                    <ChevronRight className="ml-auto size-3.5 shrink-0 transition-transform group-data-[state=open]/collapsible:rotate-90 group-data-[collapsible=icon]:hidden" />
                  </SidebarMenuButton>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub>
                    {item.items?.map((subItem) => (
                      <SidebarMenuSubItem key={subItem.title}>
                        <SidebarMenuSubButton
                          asChild
                          isActive={isItemActive(subItem.url)}
                        >
                          <Link href={subItem.url} target={subItem.external ? "_blank" : "_self"}>
                            {subItem.icon && <subItem.icon className="size-[15px] shrink-0" />}
                            <span>{subItem.title}</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </SidebarMenuItem>
            </Collapsible>
          ) : (
            // Leaf item — plain link
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton
                asChild
                tooltip={item.title}
                isActive={isItemActive(item.url)}
                className="h-9 gap-2.5 font-normal text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-primary data-[active=true]:font-medium"
              >
                {item.requiresCase ? (
                  <button
                    type="button"
                    className="group-data-[collapsible=icon]:justify-center"
                    onClick={() => onRequiresCaseClick?.(item.section ?? "")}
                  >
                    <item.icon className="size-[18px] shrink-0" />
                    <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                  </button>
                ) : (
                  <Link href={item.url} className="group-data-[collapsible=icon]:justify-center" target={item.external ? "_blank" : "_self"}>
                    <item.icon className="size-[18px] shrink-0" />
                    <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                  </Link>
                )}
              </SidebarMenuButton>
              {item.trailingAction && (
                <SidebarMenuAction
                  showOnHover
                  aria-label={item.trailingAction.label}
                  title={item.trailingAction.label}
                  onClick={item.trailingAction.onClick}
                  className="text-sidebar-foreground/60 hover:text-sidebar-foreground"
                >
                  <item.trailingAction.icon className="size-4" />
                </SidebarMenuAction>
              )}
            </SidebarMenuItem>
          )
        )}
      </SidebarMenu>
    </SidebarGroup>
  )
}
