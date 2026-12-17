import { Skeleton } from "@/components/ui/skeleton"

/** Card-grid list pages (vault/review/intake lists). */
export function ListGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-lg" />
        ))}
      </div>
    </div>
  )
}

/** Data-table detail pages (tabular review detail). */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-56" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <div className="rounded-lg border">
        <Skeleton className="h-10 w-full rounded-b-none" />
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-none border-t" />
        ))}
      </div>
    </div>
  )
}

/** Chat surfaces (assistant landing/threads, intake detail). */
export function ChatSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-6 pt-16">
      <Skeleton className="ml-auto h-16 w-2/3 rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-4/6" />
      </div>
      <Skeleton className="ml-auto h-12 w-1/2 rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  )
}

/** Whole-shell frame shown while the dashboard validates auth. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="hidden w-56 shrink-0 border-r bg-sidebar p-3 md:block">
        <Skeleton className="mb-6 h-8 w-28" />
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1">
        <div className="flex h-12 items-center border-b px-4">
          <Skeleton className="h-4 w-64" />
        </div>
        <ChatSkeleton />
      </div>
    </div>
  )
}
