"use client"

import * as React from "react"
import { useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  BrainIcon,
  PanelRightOpenIcon,
  FolderIcon,
  MicIcon,
  SearchIcon,
  Table2Icon,
  ChevronsLeft,
  ChevronsRight,
  BookOpenIcon,
  Building2Icon,
  WorkflowIcon,
} from "lucide-react"

import { CreateNewMenu } from "@/components/create-new-menu"
import { NavMain } from "@/components/nav-main"
import { NavSecondary } from "@/components/nav-secondary"
import { NavUser } from "@/components/nav-user"
import { NotificationsPanel } from "@/components/notifications-panel"
import CaseSwitcher from "@/components/case-switcher"
import { toast } from "sonner"
import { useCase } from "@/components/case-context"
import { useUser } from "@/components/user-context"
import { useCapabilities } from "@/components/capabilities-context"
import { useOrg } from "@/components/org/org-context"
import type { CapabilitiesConfig } from "@/lib/capabilities/capabilities"
import { UsageIndicator } from "@/components/usage-indicator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import Image from "next/image"
import { ShimmeringText } from "@/components/ui/shadcn-io/shimmering-text"

// Case-scoped nav. When a case is active, links are prefixed with its id so the
// URL carries the case; with no case, they fall back to the dashboard (where the
// user picks a case first).
function buildNavMain(caseId: string | undefined, capabilities: CapabilitiesConfig, hasFirm: boolean) {
  const base = caseId ? `/dashboard/${caseId}` : '/dashboard';
  // No case selected → these sections don't exist at a bare /dashboard/<section>
  // URL (only /dashboard/[caseId]/<section> does), so clicking them must open
  // the case-selection dialog instead of navigating to a 404 or bouncing silently.
  const requiresCase = !caseId
  return {
  navMain: [
    {
      title: "Assistant",
      url: `${base}/assistant`,
      icon: BrainIcon,
      requiresCase,
      section: "assistant",
    },
    {
      title: "Files",
      url: `${base}/vault`,
      icon: FolderIcon,
      requiresCase,
      section: "vault",
      // Legora-style quick panel: hover the row → expand icon opens the
      // slide-over files drawer without leaving the current page.
      trailingAction: {
        icon: PanelRightOpenIcon,
        label: "Open files panel",
        onClick: () => window.dispatchEvent(new CustomEvent("open-files-drawer")),
      },
    },
    {
      title: "Tabular Reviews",
      url: `${base}/review`,
      icon: Table2Icon,
      capability: 'tabular_review',
      requiresCase,
      section: "review",
    },
    {
      title: "Intake",
      url: `${base}/intake`,
      icon: MicIcon,
      capability: 'intake',
      requiresCase,
      section: "intake",
    },
    // Firm-wide surfaces. These are NOT case-scoped, so they carry no
    // requiresCase — a partner reviewing the clause bank or the month's matter
    // costs has no reason to pick a matter first.
    {
      title: "Playbooks",
      url: "/dashboard/playbooks",
      icon: BookOpenIcon,
      capability: 'workflows',
    },
    {
      title: "Workflows",
      url: "/dashboard/workflows/studio",
      icon: WorkflowIcon,
      capability: 'workflows',
    },
    ...(hasFirm
      ? [
          {
            title: "Firm",
            url: "/dashboard/firm",
            icon: Building2Icon,
            capability: 'org_admin' as const,
          },
        ]
      : []),
  ].filter((item) => !('capability' in item) || capabilities[item.capability as keyof CapabilitiesConfig] !== false),
  navSecondary: []
  }
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { forceCaseRestoration, selectedCase } = useCase();
  const { user } = useUser();
  const { capabilities } = useCapabilities();
  // "Firm" only appears for someone who is actually in one. On a deployment with
  // no organizations the nav looks exactly as it did before v4.
  const { org } = useOrg();
  const { toggleSidebar, state } = useSidebar();
  const router = useRouter();

  const data = buildNavMain(selectedCase?.id, capabilities, Boolean(org));

  // "Assistant"/"Files"/"Tabular Reviews"/"Intake" are case-scoped routes —
  // with no case selected, clicking one doesn't exist as a URL (only
  // /dashboard/[caseId]/... does). Nudge the user to /dashboard, which is
  // already the case picker — no extra dialog needed for something already
  // on screen there.
  const handleRequiresCaseClick = () => {
    toast.info("Select a case to continue.");
    router.push("/dashboard");
  };

  // Ensure case restoration when sidebar loads
  useEffect(() => {
    forceCaseRestoration()
  }, [forceCaseRestoration])

  // Convert user to the format expected by NavUser
  const userView = user ? {
    name: user.name,
    email: user.email,
    avatar: user.avatar
  } : { name: "User", email: "", avatar: "/logo.svg" }

  return (
    <Sidebar
      collapsible="icon"
      variant="sidebar"
      className="z-40"
      {...props}
    >
      <SidebarRail />
      <SidebarHeader className="gap-1 px-3 pt-3 pb-2 group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              asChild
              className="hover:bg-transparent active:bg-transparent focus-visible:bg-transparent cursor-default"
            >
              <a>
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg group-data-[collapsible=icon]:mx-auto">
                  <Image
                    src="/logo.svg"
                    alt="LISA Logo"
                    className="filter-none dark:invert"
                    width={28}
                    height={28}
                  />
                </div>
                <div className="grid flex-1 text-left leading-tight ml-2.5 group-data-[collapsible=icon]:hidden min-w-0">
                  <span className="font-semibold text-sidebar-foreground text-base tracking-tight">LISA</span>
                  {process.env.NEXT_PUBLIC_POCKETBASE_URL && (
                    <ShimmeringText
                      text={process.env.NEXT_PUBLIC_POCKETBASE_URL.includes("staging") ? "Staging Access" : "Premium Access"}
                      className="block min-w-0 truncate text-[11px] font-medium tracking-wide"
                      color={process.env.NEXT_PUBLIC_POCKETBASE_URL.includes("staging") ? "#eb4242" : "#9A7B2E"}
                      shimmeringColor="#FFE9A8"
                      duration={1.4}
                    />
                  )}
                </div>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <CreateNewMenu />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Search"
              className="h-9 gap-2.5 font-normal text-sidebar-foreground/70 hover:text-sidebar-foreground"
              onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
            >
              <SearchIcon className="size-[18px] shrink-0" />
              <span className="group-data-[collapsible=icon]:hidden flex-1 text-left">Search</span>
              <kbd className="group-data-[collapsible=icon]:hidden ml-auto rounded border border-sidebar-border bg-sidebar-muted px-1.5 font-mono text-[10px] text-sidebar-muted-foreground">⌘K</kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <div className="px-3 pt-2 group-data-[collapsible=icon]:hidden">
          <CaseSwitcher />
        </div>
        <NavMain items={data.navMain} onRequiresCaseClick={handleRequiresCaseClick} />
        <NavSecondary items={data.navSecondary} className="mt-auto" />
        <UsageIndicator />
      </SidebarContent>
      <SidebarFooter className="gap-1 px-3 pt-2 pb-3 group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={toggleSidebar}
              tooltip={state === "collapsed" ? "Expand" : "Collapse"}
              className="text-sidebar-foreground/70 hover:text-sidebar-foreground"
            >
              {state === "collapsed" ? (
                <ChevronsRight className="size-4" />
              ) : (
                <ChevronsLeft className="size-4" />
              )}
              <span>Collapse</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            {/* Replaces the old Support mailto — Support moved into NavUser so
                the link is still reachable. See the notifications spec. */}
            <NotificationsPanel />
          </SidebarMenuItem>
        </SidebarMenu>
        <NavUser user={userView} />
      </SidebarFooter>
    </Sidebar>
  )
}
