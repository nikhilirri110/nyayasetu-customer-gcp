"use client"

import { FolderOpenIcon, SidebarIcon } from "lucide-react"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { useSidebar } from "@/components/ui/sidebar"
import { useCase } from "@/components/case-context"
import { useHeaderState } from "@/components/header-actions"
import { sectionLabelFor, sectionListHref } from "@/lib/breadcrumbs"

export function SiteHeader() {
  const { toggleSidebar } = useSidebar()
  const pathname = usePathname()
  const { selectedCase } = useCase()
  const { actions, itemTitle } = useHeaderState()

  // /dashboard/[caseId]/<section>/<maybe id>
  const segments = pathname?.split("/").filter(Boolean) ?? []
  const section = segments[2]
  const sectionLabel = sectionLabelFor(section)
  const showItem = Boolean(itemTitle)
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : "/dashboard"
  // Documents are listed inside Files, not at /docs — that segment has no index
  // page, so linking the crumb there 404'd on the way back from a document.
  const sectionHref = sectionListHref(base, section)

  return (
    <header className="bg-background sticky top-0 z-40 flex h-12 w-full shrink-0 items-center gap-2 border-b px-3">
      <Button
        className="size-8 md:hidden"
        variant="ghost"
        size="icon"
        onClick={toggleSidebar}
        aria-label="Toggle sidebar"
      >
        <SidebarIcon />
      </Button>
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          {selectedCase && (
            <BreadcrumbItem className="max-w-48 truncate">
              {sectionLabel ? (
                <BreadcrumbLink href={`${base}/assistant`}>{selectedCase.name}</BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{selectedCase.name}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          )}
          {selectedCase && sectionLabel && <BreadcrumbSeparator />}
          {sectionLabel && (
            <BreadcrumbItem>
              {showItem && sectionHref ? (
                <BreadcrumbLink href={sectionHref}>{sectionLabel}</BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{sectionLabel}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          )}
          {showItem && (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem className="max-w-64 truncate">
                <BreadcrumbPage>{itemTitle}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      {selectedCase && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Files"
          onClick={() => window.dispatchEvent(new CustomEvent("open-files-drawer"))}
        >
          <FolderOpenIcon />
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </header>
  )
}
