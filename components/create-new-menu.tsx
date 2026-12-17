"use client"

import { Plus, MessageSquarePlus, MicIcon, PenLineIcon, Table2Icon, UploadIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useCase } from "@/components/case-context"
import { useCapabilities } from "@/components/capabilities-context"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"

/** Legora-style "+ Create new" sidebar action. Each entry routes into the
 * active case; the pages open their create dialog when `?new=1` is present. */
export function CreateNewMenu() {
  const router = useRouter()
  const { selectedCase } = useCase()
  const { isCapabilityEnabled } = useCapabilities()
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : null

  const items = [
    { label: "New chat", icon: MessageSquarePlus, href: base && `${base}/assistant/new` },
    { label: "New intake session", icon: MicIcon, href: base && isCapabilityEnabled("intake") && `${base}/intake?new=1` },
    { label: "New tabular review", icon: Table2Icon, href: base && isCapabilityEnabled("tabular_review") && `${base}/review?new=1` },
    { label: "New document", icon: PenLineIcon, href: base && isCapabilityEnabled("editor") && `${base}/vault?newdoc=1` },
    { label: "Upload files", icon: UploadIcon, href: base && `${base}/vault?upload=1` },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          tooltip="Create new"
          className="h-9 gap-2.5 font-medium text-sidebar-foreground border border-sidebar-border bg-card shadow-sm hover:bg-sidebar-accent"
        >
          <Plus className="size-[18px] shrink-0" />
          <span className="group-data-[collapsible=icon]:hidden">Create new</span>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            disabled={!item.href}
            onClick={() => item.href && router.push(item.href)}
          >
            <item.icon className="size-4" />
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
