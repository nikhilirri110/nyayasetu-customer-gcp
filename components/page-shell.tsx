"use client"

import * as React from "react"
import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

export function ListShell({
  search,
  isEmpty,
  isFiltered,
  emptyState,
  noMatchState,
  children,
}: {
  search: { value: string; onChange: (v: string) => void; placeholder?: string }
  isEmpty: boolean
  isFiltered: boolean
  emptyState: React.ReactNode
  noMatchState?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="space-y-4">
      {!isEmpty && (
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            placeholder={search.placeholder ?? "Search…"}
            className="pl-9"
          />
        </div>
      )}
      {isEmpty ? emptyState : isFiltered ? (noMatchState ?? emptyState) : children}
    </div>
  )
}
