"use client"

import * as React from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"

export type TableReviewRecord = {
  id: string
  name: string
  caseId: string
  columns: string[]
  rows: Record<string, unknown>[]
  created?: string
  updated?: string
}

export function SimpleTableReview({ columns, rows }: { columns: string[]; rows: Record<string, unknown>[] }) {
  const cols = Array.isArray(columns) ? columns : []
  const data = Array.isArray(rows) ? rows : []

  if (cols.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
        <p className="text-sm">No columns defined yet.</p>
        <p className="text-xs">Add columns to start building your table review.</p>
      </div>
    )
  }

  return (
    <div className="w-full overflow-auto rounded-md border">
      <Table>
        <TableHeader className="bg-muted sticky top-0 z-10">
          <TableRow>
            {cols.map((c) => (
              <TableHead key={c} className="whitespace-nowrap">{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.length === 0 ? (
            <TableRow>
              <TableCell colSpan={cols.length} className="h-24 text-center text-muted-foreground">
                No rows yet.
              </TableCell>
            </TableRow>
          ) : (
            data.map((row, i) => (
              <TableRow key={i}>
                {cols.map((c) => {
                  const v = row?.[c]
                  const value = typeof v === "object" ? JSON.stringify(v) : (v ?? "") as string
                  return <TableCell key={c} className="align-top max-w-[28rem] whitespace-pre-wrap break-words">{String(value)}</TableCell>
                })}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}

export function TableMetaBar({ name, rowsCount, columnsCount, updated }: { name: string; rowsCount: number; columnsCount: number; updated?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Badge variant="outline">{columnsCount} columns</Badge>
      <Badge variant="outline">{rowsCount} rows</Badge>
      {updated ? <span className="ml-2">Updated {new Date(updated).toLocaleString()}</span> : null}
    </div>
  )
}


