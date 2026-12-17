"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  Columns3CogIcon,
  Star,
  Filter,
  X,
  Search,
  EllipsisVerticalIcon,
  Trash2Icon,
  DownloadIcon,
} from "lucide-react"
import {
  ColumnDef,
  ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  Row,
  SortingState,
  useReactTable,
  VisibilityState,
} from "@tanstack/react-table"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Checkbox } from "@/components/ui/checkbox"
import pb from "@/lib/pocketbase"
import { toast } from "sonner"
import { hasPlaybookDesignAccess } from "@/lib/access-control"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

// Practice Area Filter Content Component
function PracticeAreaFilterContent({
  areas,
  selected,
  onToggle,
  onClear,
}: {
  areas: string[]
  selected: string[]
  onToggle: (area: string) => void
  onClear: () => void
}) {
  const [searchTerm, setSearchTerm] = React.useState("")

  const filteredAreas = React.useMemo(() => {
    if (!searchTerm.trim()) return areas
    const term = searchTerm.toLowerCase()
    return areas.filter((area) => area.toLowerCase().includes(term))
  }, [areas, searchTerm])

  return (
    <>
      <Input
        placeholder="Q Search"
        className="mb-2"
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
      />
      <ScrollArea className="h-64">
        <div className="space-y-2">
          {filteredAreas.map((area) => (
            <div
              key={area}
              className="flex items-center space-x-2 py-1"
            >
              <Checkbox
                id={`practice-${area}`}
                checked={selected.includes(area)}
                onCheckedChange={() => onToggle(area)}
              />
              <Label
                htmlFor={`practice-${area}`}
                className="cursor-pointer flex-1 text-sm font-normal"
              >
                {area}
              </Label>
            </div>
          ))}
          {filteredAreas.length === 0 && (
            <div className="text-sm text-muted-foreground py-4 text-center">
              No practice areas found
            </div>
          )}
        </div>
      </ScrollArea>
      {selected.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full mt-2"
          onClick={onClear}
        >
          Clear all
        </Button>
      )}
    </>
  )
}

export interface Playbook {
  id: string
  name: string
  type: string
  category: string
  practiceArea?: string // Legacy
  documentType?: string // Legacy
  practiceAreas?: string[] // New
  documentTypes?: string[] // New
  starred: boolean
  query: string
  description: string
  sources: any
  metadata: any
  extractionSchema?: any
  automationLogic?: any
  draftConfig?: any
  expectedInput?: any
  created: string
  updated: string
}

// Create columns function that accepts onDelete callback
const createColumns = (onDelete?: (id: string) => void): ColumnDef<Playbook>[] => [
  {
    id: "starred",
    header: () => null,
    cell: ({ row }) => {
      const handleStarToggle = async (e: React.MouseEvent) => {
        e.stopPropagation()
        try {
          await pb.collection("playbooks").update(row.original.id, {
            starred: !row.original.starred,
          })
          // Optimistically update
          row.original.starred = !row.original.starred
          toast.success(row.original.starred ? "Starred" : "Unstarred")
        } catch (error) {
          console.error("Failed to toggle star:", error)
          toast.error("Failed to update star status")
        }
      }

      return (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={handleStarToggle}
        >
          <Star
            className={`h-4 w-4 ${
              row.original.starred
                ? "fill-yellow-400 text-yellow-400"
                : "text-muted-foreground"
            }`}
          />
        </Button>
      )
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "created",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Created
        <ChevronDownIcon
          className={`ml-1 size-4 transition-transform ${
            column.getIsSorted() === "desc" ? "rotate-180" : ""
          }`}
        />
      </Button>
    ),
    sortingFn: (rowA, rowB, columnId) => {
      const a = new Date((rowA.getValue<string>(columnId) || "")).getTime()
      const b = new Date((rowB.getValue<string>(columnId) || "")).getTime()
      const aNum = Number.isFinite(a) ? a : 0
      const bNum = Number.isFinite(b) ? b : 0
      return aNum === bNum ? 0 : aNum > bNum ? 1 : -1
    },
    sortDescFirst: true,
    cell: ({ row }) => {
      const d = new Date(row.original.created)
      if (isNaN(d.getTime())) return row.original.created
      const month = d.toLocaleString("default", { month: "short" })
      const day = d.getDate()
      return `${month} ${day}`
    },
  },
  {
    accessorKey: "name",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Name
        <ChevronDownIcon
          className={`ml-1 size-4 transition-transform ${
            column.getIsSorted() === "desc" ? "rotate-180" : ""
          }`}
        />
      </Button>
    ),
    cell: ({ row }) => (
      <div className="font-medium">{row.original.name}</div>
    ),
    enableHiding: false,
  },
  {
    accessorKey: "type",
    header: "Type",
    cell: ({ row }) => (
      <Badge variant="outline" className="text-muted-foreground px-1.5">
        {row.original.type || "—"}
      </Badge>
    ),
  },
  {
    accessorKey: "category",
    header: "Category",
    cell: ({ row }) => (
      <Badge variant="outline" className="text-muted-foreground px-1.5">
        {row.original.category || "—"}
      </Badge>
    ),
  },
  {
    id: "practiceAreas",
    header: "Practice area",
    cell: ({ row }) => {
      const areas = row.original.practiceAreas || (row.original.practiceArea ? [row.original.practiceArea] : [])
      return (
        <div className="flex flex-wrap gap-1">
          {areas.length > 0 ? (
            areas.map((area: string) => (
              <Badge key={area} variant="outline" className="text-xs">
                {area}
              </Badge>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </div>
      )
    },
  },
  {
    id: "documentTypes",
    header: "Document type",
    cell: ({ row }) => {
      const types = row.original.documentTypes || (row.original.documentType ? [row.original.documentType] : [])
      return (
        <div className="flex flex-wrap gap-1">
          {types.length > 0 ? (
            types.map((type: string) => (
              <Badge key={type} variant="outline" className="text-xs">
                {type}
              </Badge>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </div>
      )
    },
  },
  {
    id: "actions",
    header: () => null,
    cell: ({ row }) => <ActionsCell row={row} onDelete={onDelete} />,
    enableSorting: false,
  },
]

// Actions cell component with delete and export functionality
function ActionsCell({ 
  row, 
  onDelete 
}: { 
  row: Row<Playbook>
  onDelete?: (id: string) => void
}) {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const canDelete = hasPlaybookDesignAccess('write')

  const handleDelete = async () => {
    try {
      setLoading(true)
      await pb.collection("playbooks").delete(row.original.id)
      toast.success("Playbook deleted successfully")
      setConfirmDeleteOpen(false)
      onDelete?.(row.original.id)
    } catch (error) {
      console.error("Failed to delete playbook:", error)
      toast.error("Failed to delete playbook")
    } finally {
      setLoading(false)
    }
  }

  const handleExport = () => {
    try {
      const playbookData = {
        name: row.original.name,
        type: row.original.type,
        category: row.original.category,
        practiceArea: row.original.practiceArea,
        documentType: row.original.documentType,
        practiceAreas: row.original.practiceAreas,
        documentTypes: row.original.documentTypes,
        starred: row.original.starred,
        query: row.original.query,
        description: row.original.description,
        sources: row.original.sources,
        metadata: row.original.metadata,
        extractionSchema: row.original.extractionSchema,
        automationLogic: row.original.automationLogic,
        draftConfig: row.original.draftConfig,
        expectedInput: row.original.expectedInput,
      }

      const jsonString = JSON.stringify(playbookData, null, 2)
      const blob = new Blob([jsonString], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `${row.original.name.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      toast.success("Playbook exported successfully")
    } catch (error) {
      console.error("Failed to export playbook:", error)
      toast.error("Failed to export playbook")
    }
  }

  const handleButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation()
  }

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
    setConfirmDeleteOpen(true)
  }

  const handleExportClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
    handleExport()
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="data-[state=open]:bg-muted text-muted-foreground flex size-8"
            size="icon"
            onClick={handleButtonClick}
          >
            <EllipsisVerticalIcon className="h-4 w-4" />
            <span className="sr-only">Open menu</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onClick={handleExportClick}>
            <DownloadIcon className="mr-2 h-4 w-4" />
            Export
          </DropdownMenuItem>
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleDeleteClick}
                variant="destructive"
                className="text-red-500"
              >
                <span className="flex items-center text-red-500">
                  <Trash2Icon className="mr-2 h-4 w-4 text-red-500" />
                  Delete
                </span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Confirm Delete */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete playbook?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &quot;{row.original.name}&quot;. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading} onClick={handleButtonClick}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.stopPropagation()
                handleDelete()
              }}
              disabled={loading}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {loading ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function PlaybookRow({ row }: { row: Row<Playbook> }) {
  const router = useRouter()

  const handleRowClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    if (
      target.closest("button") ||
      target.closest('[role="button"]') ||
      target.closest('[data-radix-collection-item]') ||
      target.closest('[role="menuitem"]') ||
      target.closest('[role="menu"]') ||
      target.closest('[role="dialog"]') ||
      target.closest('[data-radix-dialog-content]') ||
      target.closest("input") ||
      target.closest("textarea")
    ) {
      return
    }

    router.push(`/dashboard/playbooks/${row.original.id}`)
  }

  return (
    <TableRow
      data-state={row.getIsSelected() && "selected"}
      className="cursor-pointer hover:bg-muted/50"
      onClick={handleRowClick}
    >
      {row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </TableCell>
      ))}
    </TableRow>
  )
}

export function PlaybooksDataTable({
  data: initialData,
  onDelete,
}: {
  data: Playbook[]
  onDelete?: (id: string) => void
}) {
  const [data, setData] = React.useState(() => initialData)
  React.useEffect(() => {
    setData(initialData)
  }, [initialData])

  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({})
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  )
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [pagination, setPagination] = React.useState({
    pageIndex: 0,
    pageSize: 10,
  })

  // Search state
  const [search, setSearch] = React.useState("")

  // Filter states
  const [starredFilter, setStarredFilter] = React.useState(false)
  const [typeFilter, setTypeFilter] = React.useState<string>("all")
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all")
  const [practiceAreaFilter, setPracticeAreaFilter] = React.useState<string[]>([])
  const [documentTypeSearch, setDocumentTypeSearch] = React.useState("")

  // Get unique values for filters
  const uniqueTypes = React.useMemo(
    () => Array.from(new Set(data.map((p) => p.type).filter(Boolean))).sort(),
    [data]
  )
  const uniqueCategories = React.useMemo(
    () =>
      Array.from(new Set(data.map((p) => p.category).filter(Boolean))).sort(),
    [data]
  )
  const uniquePracticeAreas = React.useMemo(() => {
    const areas = new Set<string>()
    data.forEach((p) => {
      if (p.practiceAreas && Array.isArray(p.practiceAreas)) {
        p.practiceAreas.forEach((area: string) => areas.add(area))
      } else if (p.practiceArea) {
        areas.add(p.practiceArea)
      }
    })
    return Array.from(areas).sort()
  }, [data])
  
  const uniqueDocumentTypes = React.useMemo(() => {
    const types = new Set<string>()
    data.forEach((p) => {
      if (p.documentTypes && Array.isArray(p.documentTypes)) {
        p.documentTypes.forEach((type: string) => types.add(type))
      } else if (p.documentType) {
        types.add(p.documentType)
      }
    })
    return Array.from(types).sort()
  }, [data])

  // Apply filters to data
  const displayData = React.useMemo(() => {
    let filtered = data

    // Search filter
    const q = search.trim().toLowerCase()
    if (q) {
      filtered = filtered.filter(
        (playbook) =>
          playbook.name.toLowerCase().includes(q) ||
          playbook.type?.toLowerCase().includes(q) ||
          playbook.category?.toLowerCase().includes(q) ||
          playbook.practiceArea?.toLowerCase().includes(q) ||
          playbook.documentType?.toLowerCase().includes(q) ||
          (playbook.practiceAreas || []).some((area: string) => area.toLowerCase().includes(q)) ||
          (playbook.documentTypes || []).some((type: string) => type.toLowerCase().includes(q))
      )
    }

    // Starred filter
    if (starredFilter) {
      filtered = filtered.filter((playbook) => playbook.starred)
    }

    // Type filter
    if (typeFilter !== "all") {
      filtered = filtered.filter((playbook) => playbook.type === typeFilter)
    }

    // Category filter
    if (categoryFilter !== "all") {
      filtered = filtered.filter(
        (playbook) => playbook.category === categoryFilter
      )
    }

    // Practice area filter
    if (practiceAreaFilter.length > 0) {
      filtered = filtered.filter((playbook) => {
        const areas = playbook.practiceAreas || (playbook.practiceArea ? [playbook.practiceArea] : [])
        return practiceAreaFilter.some((filterArea) => areas.includes(filterArea))
      })
    }

    // Document type search
    if (documentTypeSearch.trim()) {
      const docSearch = documentTypeSearch.trim().toLowerCase()
      filtered = filtered.filter((playbook) => {
        const types = playbook.documentTypes || (playbook.documentType ? [playbook.documentType] : [])
        return types.some((type: string) => type.toLowerCase().includes(docSearch))
      })
    }

    return filtered
  }, [
    data,
    search,
    starredFilter,
    typeFilter,
    categoryFilter,
    practiceAreaFilter,
    documentTypeSearch,
  ])

  const activeFilterCount = React.useMemo(() => {
    let count = 0
    if (starredFilter) count++
    if (typeFilter !== "all") count++
    if (categoryFilter !== "all") count++
    if (practiceAreaFilter.length > 0) count++
    if (documentTypeSearch.trim()) count++
    return count
  }, [starredFilter, typeFilter, categoryFilter, practiceAreaFilter, documentTypeSearch])

  const handleResetFilters = () => {
    setStarredFilter(false)
    setTypeFilter("all")
    setCategoryFilter("all")
    setPracticeAreaFilter([])
    setDocumentTypeSearch("")
  }

  const handlePracticeAreaToggle = (area: string) => {
    setPracticeAreaFilter((prev) =>
      prev.includes(area)
        ? prev.filter((a) => a !== area)
        : [...prev, area]
    )
  }

  const table = useReactTable<Playbook>({
    data: displayData,
    columns: createColumns(onDelete),
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      pagination,
    },
    initialState: {
      pagination: {
        pageSize: 10,
      },
    },
  })

  return (
    <Tabs defaultValue="outline" className="w-full flex-col justify-start gap-6">
      <div className="flex flex-col gap-2 px-4 lg:px-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 min-w-0 items-center gap-2">
          <Label htmlFor="playbook-search" className="sr-only">
            Search
          </Label>
          <Input
            id="playbook-search"
            placeholder="Search playbooks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-8"
            >
              <X className="h-4 w-4 mr-2" />
              Reset
            </Button>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-8">
                <Filter className="h-4 w-4 mr-2" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="ml-2 bg-primary text-primary-foreground rounded-full px-1.5 py-0.5 text-xs">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80" align="end">
              <div className="space-y-4">
                <div className="font-semibold">Additional filters</div>
                
                {/* Starred Filter */}
                <div className="flex items-center justify-between">
                  <Label htmlFor="starred-filter">Starred</Label>
                  <Switch
                    id="starred-filter"
                    checked={starredFilter}
                    onCheckedChange={setStarredFilter}
                  />
                </div>

                {/* Type Filter */}
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select value={typeFilter} onValueChange={setTypeFilter}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All types</SelectItem>
                      {uniqueTypes.map((type) => (
                        <SelectItem key={type} value={type}>
                          {type}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Category Filter */}
                <div className="space-y-2">
                  <Label>Category</Label>
                  <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All categories</SelectItem>
                      {uniqueCategories.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Practice Area Filter */}
                <div className="space-y-2">
                  <Label>Practice area</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-full justify-between"
                      >
                        {practiceAreaFilter.length === 0
                          ? "Select..."
                          : practiceAreaFilter.length === 1
                          ? practiceAreaFilter[0]
                          : `${practiceAreaFilter.length} selected`}
                        <ChevronDownIcon className="h-4 w-4" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-80" align="start">
                      <PracticeAreaFilterContent
                        areas={uniquePracticeAreas}
                        selected={practiceAreaFilter}
                        onToggle={handlePracticeAreaToggle}
                        onClear={() => setPracticeAreaFilter([])}
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Document Type Filter */}
                <div className="space-y-2">
                  <Label>Document type</Label>
                  <Input
                    placeholder="Q Search"
                    value={documentTypeSearch}
                    onChange={(e) => setDocumentTypeSearch(e.target.value)}
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8">
                <Columns3CogIcon className="h-4 w-4 mr-2" />
                <span className="hidden lg:inline">Customize Columns</span>
                <span className="lg:hidden">Columns</span>
                <ChevronDownIcon className="h-4 w-4 ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {table
                .getAllColumns()
                .filter(
                  (column) =>
                    typeof column.accessorFn !== "undefined" &&
                    column.getCanHide()
                )
                .map((column) => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={(value) =>
                        column.toggleVisibility(!!value)
                      }
                    >
                      {column.id}
                    </DropdownMenuCheckboxItem>
                  )
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <TabsContent
        value="outline"
        className="relative flex flex-col gap-4 overflow-auto px-4 lg:px-6"
      >
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted sticky top-0 z-10">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    return (
                      <TableHead key={header.id} colSpan={header.colSpan}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                      </TableHead>
                    )
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map((row) => (
                  <PlaybookRow key={row.id} row={row} />
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={table.getAllColumns().length}
                    className="h-24 text-center"
                  >
                    No playbooks found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <div className="flex items-center justify-between px-4">
          <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
            {table.getFilteredRowModel().rows.length} playbook(s) found.
          </div>
          <div className="flex w-full items-center gap-8 lg:w-fit">
            <div className="hidden items-center gap-2 lg:flex">
              <Label htmlFor="rows-per-page" className="text-sm font-medium">
                Rows per page
              </Label>
              <Select
                value={`${table.getState().pagination.pageSize}`}
                onValueChange={(value) => {
                  table.setPageSize(Number(value))
                }}
              >
                <SelectTrigger size="sm" className="w-20" id="rows-per-page">
                  <SelectValue
                    placeholder={table.getState().pagination.pageSize}
                  />
                </SelectTrigger>
                <SelectContent side="top">
                  {[10, 20, 30, 40, 50].map((pageSize) => (
                    <SelectItem key={pageSize} value={`${pageSize}`}>
                      {pageSize}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-fit items-center justify-center text-sm font-medium">
              Page {table.getState().pagination.pageIndex + 1} of{" "}
              {table.getPageCount()}
            </div>
            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <Button
                variant="outline"
                className="hidden h-8 w-8 p-0 lg:flex"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to first page</span>
                <ChevronsLeftIcon />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to previous page</span>
                <ChevronLeftIcon />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to next page</span>
                <ChevronRightIcon />
              </Button>
              <Button
                variant="outline"
                className="hidden size-8 lg:flex"
                size="icon"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to last page</span>
                <ChevronsRightIcon />
              </Button>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  )
}

