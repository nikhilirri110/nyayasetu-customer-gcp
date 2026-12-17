"use client"

import * as React from "react"
import { toast } from "sonner"
import {
  AlertTriangle,
  Building2,
  Check,
  Download,
  Loader2,
  Plus,
  Scale,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { pb } from "@/lib/pocketbase"
import { cn } from "@/lib/utils"
import { formatUsageCurrency } from "@/lib/billing/usage-display"
import { useOrg, orgRequest, type SeatUsage } from "@/components/org/org-context"
import {
  ORG_ROLE_DESCRIPTIONS,
  ORG_ROLE_LABELS,
  type OrgHouseStyle,
  type OrgMemberView,
  type OrgRole,
} from "@/lib/org/types"
import { terms } from '@/lib/os/country';

type Panel = "overview" | "members" | "billback" | "knowledge" | "security"

const PANELS: { id: Panel; label: string; icon: typeof Users }[] = [
  { id: "overview", label: "Overview", icon: Building2 },
  { id: "members", label: "People & seats", icon: Users },
  { id: "billback", get label() { return `${terms().Matter} cost`; }, icon: Wallet },
  { id: "knowledge", label: "Knowledge", icon: Scale },
  { id: "security", label: "Security", icon: ShieldAlert },
]

export function FirmAdmin() {
  const { org, role, seats, budget, isAdmin, loading, refresh } = useOrg()
  const [panel, setPanel] = React.useState<Panel>("overview")

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Loading firm…
      </div>
    )
  }

  if (!org) return <NoFirmState />

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
          <Badge variant="secondary" className="capitalize">
            {org.plan}
          </Badge>
          {role && <Badge variant="outline">{ORG_ROLE_LABELS[role]}</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {seats ? `${seats.active} of ${seats.seats} seats in use` : "Firm workspace"}
          {org.dataRegion ? ` · data region ${org.dataRegion.toUpperCase()}` : ""}
        </p>
      </header>

      <nav className="mb-6 flex flex-wrap gap-1 border-b">
        {PANELS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPanel(p.id)}
            className={cn(
              "flex items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors",
              panel === p.id
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <p.icon className="size-4" />
            {p.label}
          </button>
        ))}
      </nav>

      {!isAdmin && (
        <div className="mb-6 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <span>
            You are a {role ? ORG_ROLE_LABELS[role].toLowerCase() : "member"} of this firm. Firm settings are
            read-only for you — ask an administrator to make changes.
          </span>
        </div>
      )}

      {panel === "overview" && <OverviewPanel seats={seats} budget={budget} onSaved={refresh} />}
      {panel === "members" && <MembersPanel canEdit={isAdmin} />}
      {panel === "billback" && <BillbackPanel />}
      {panel === "knowledge" && <KnowledgePanel canEdit={isAdmin} />}
      {panel === "security" && <SecurityPanel canEdit={isAdmin} onSaved={refresh} />}
    </div>
  )
}

function NoFirmState() {
  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center">
      <Building2 className="mx-auto mb-4 size-10 text-muted-foreground" />
      <h1 className="text-xl font-semibold">No firm workspace</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This account is not part of a firm, so it runs on the platform&rsquo;s own settings and your personal
        spending cap. Seats, shared capabilities, {terms().matter} cost attribution and the firm knowledge library become
        available once a firm workspace is created for your organization.
      </p>
    </div>
  )
}

// ---- Overview ----

function OverviewPanel({
  seats,
  budget,
  onSaved,
}: {
  seats: SeatUsage | null
  budget: ReturnType<typeof useOrg>["budget"]
  onSaved: () => Promise<void>
}) {
  const { org, role, isAdmin } = useOrg()
  const [name, setName] = React.useState(org?.name ?? "")
  const [budgetInput, setBudgetInput] = React.useState(String(budget?.budget ?? ""))
  const [groups, setGroups] = React.useState((org?.practiceGroups ?? []).join(", "))
  const [saving, setSaving] = React.useState(false)

  const save = async () => {
    setSaving(true)
    try {
      const parsedBudget = budgetInput.trim() === "" ? 0 : Number(budgetInput)
      if (Number.isNaN(parsedBudget) || parsedBudget < 0) throw new Error("Budget must be a positive number")
      await orgRequest("/api/org", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          monthlyBudgetUsd: parsedBudget,
          practiceGroups: groups
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean),
        }),
      })
      await onSaved()
      toast.success("Firm settings saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  const spendPct =
    budget?.budget && budget.budget > 0 ? Math.min(100, (budget.spend / budget.budget) * 100) : 0

  return (
    <div className="space-y-8">
      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Seats in use" value={seats ? `${seats.active} / ${seats.seats}` : "—"} />
        <StatCard
          label={`AI spend · ${budget?.period ?? ""}`}
          value={budget ? formatUsageCurrency(budget.spend) : "—"}
          hint={budget?.budget ? `of ${formatUsageCurrency(budget.budget)} budget` : "no firm budget set"}
          danger={Boolean(budget?.overBudget)}
        />
        <StatCard label="Plan" value={org?.plan ?? "—"} hint={role === "owner" ? "You can change this" : undefined} />
      </section>

      {budget?.budget ? (
        <div>
          <Progress value={spendPct} className={cn(budget.overBudget && "[&>div]:bg-destructive")} />
          <p className="mt-2 text-xs text-muted-foreground">
            {budget.overBudget
              ? "The firm has reached its monthly budget — new agent runs are blocked until it is raised or the month rolls over."
              : `${Math.round(spendPct)}% of this month's firm budget used.`}
          </p>
        </div>
      ) : null}

      <Separator />

      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-medium">Firm details</h2>
          <p className="text-xs text-muted-foreground">
            The monthly budget is a firm-wide ceiling that applies on top of each person&rsquo;s own cap. Leave it
            at 0 for no firm ceiling.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Firm name">
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} />
          </Field>
          <Field label="Monthly AI budget (USD)">
            <Input
              type="number"
              min={0}
              step={50}
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              disabled={!isAdmin}
              placeholder="0 = no firm ceiling"
            />
          </Field>
        </div>

        <Field label="Practice groups" hint={`Comma separated. Used to group people and to break down ${terms().matter} cost.`}>
          <Input
            value={groups}
            onChange={(e) => setGroups(e.target.value)}
            disabled={!isAdmin}
            placeholder="Litigation, Corporate, Employment"
          />
        </Field>

        {isAdmin && (
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save
          </Button>
        )}
      </section>

      <Separator />

      <HouseStylePanel canEdit={isAdmin} onSaved={onSaved} />
    </div>
  )
}

function HouseStylePanel({ canEdit, onSaved }: { canEdit: boolean; onSaved: () => Promise<void> }) {
  const { org } = useOrg()
  const [style, setStyle] = React.useState<OrgHouseStyle>(org?.houseStyle ?? {})
  const [saving, setSaving] = React.useState(false)

  const set = <K extends keyof OrgHouseStyle>(key: K, value: OrgHouseStyle[K]) =>
    setStyle((s) => ({ ...s, [key]: value }))

  const save = async () => {
    setSaving(true)
    try {
      await orgRequest("/api/org", { method: "PATCH", body: JSON.stringify({ houseStyle: style }) })
      await onSaved()
      toast.success("House style saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-sm font-medium">House style</h2>
        <p className="text-xs text-muted-foreground">
          Handed to the drafting skills on every document, so output comes out on the firm&rsquo;s letterhead in the
          firm&rsquo;s voice rather than as a generic template.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Legal name">
          <Input
            value={style.firmLegalName ?? ""}
            onChange={(e) => set("firmLegalName", e.target.value)}
            disabled={!canEdit}
            placeholder="Wilson &amp; Cole LLP"
          />
        </Field>
        <Field label="Default governing law">
          <Input
            value={style.defaultGoverningLaw ?? ""}
            onChange={(e) => set("defaultGoverningLaw", e.target.value)}
            disabled={!canEdit}
            placeholder="State of New York"
          />
        </Field>
        <Field label="Body font">
          <Input
            value={style.bodyFont ?? ""}
            onChange={(e) => set("bodyFont", e.target.value)}
            disabled={!canEdit}
            placeholder="Times New Roman"
          />
        </Field>
        <Field label="Body size (pt)">
          <Input
            type="number"
            min={8}
            max={16}
            value={style.bodyFontSizePt ?? ""}
            onChange={(e) => set("bodyFontSizePt", Number(e.target.value) || undefined)}
            disabled={!canEdit}
            placeholder="12"
          />
        </Field>
      </div>

      <Field label="Address" hint="One line per line — used in letterheads and signature blocks.">
        <Textarea
          rows={3}
          value={(style.addressLines ?? []).join("\n")}
          onChange={(e) => set("addressLines", e.target.value.split("\n"))}
          disabled={!canEdit}
        />
      </Field>

      <Field
        label="Drafting conventions"
        hint="Free text the agent must follow. Be specific — this is read on every draft."
      >
        <Textarea
          rows={4}
          value={style.draftingConventions ?? ""}
          onChange={(e) => set("draftingConventions", e.target.value)}
          disabled={!canEdit}
          placeholder={'We use "shall", never "will". Defined terms in bold on first use. No Oxford comma.'}
        />
      </Field>

      {canEdit && (
        <Button onClick={save} disabled={saving} variant="secondary">
          {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Save house style
        </Button>
      )}
    </section>
  )
}

// ---- Members ----

function MembersPanel({ canEdit }: { canEdit: boolean }) {
  const [members, setMembers] = React.useState<OrgMemberView[]>([])
  const [seats, setSeats] = React.useState<SeatUsage | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [inviteEmail, setInviteEmail] = React.useState("")
  const [inviteRole, setInviteRole] = React.useState<OrgRole>("member")
  const [inviting, setInviting] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const data = await orgRequest<{ members: OrgMemberView[]; seats: SeatUsage }>("/api/org/members")
      setMembers(data.members)
      setSeats(data.seats)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the roster")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  const invite = async () => {
    if (!inviteEmail.trim()) return
    setInviting(true)
    try {
      await orgRequest("/api/org/members", {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      })
      setInviteEmail("")
      await load()
      toast.success("Added to the firm")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add that person")
    } finally {
      setInviting(false)
    }
  }

  const update = async (membershipId: string, patch: Record<string, unknown>) => {
    try {
      await orgRequest(`/api/org/members/${membershipId}`, { method: "PATCH", body: JSON.stringify(patch) })
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update")
    }
  }

  const remove = async (membershipId: string, name: string) => {
    if (!window.confirm(`Remove ${name} from the firm? Their ${terms().matter} access is not changed.`)) return
    try {
      await orgRequest(`/api/org/members/${membershipId}`, { method: "DELETE" })
      await load()
      toast.success("Removed from the firm")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove")
    }
  }

  if (loading) return <PanelLoading />

  return (
    <div className="space-y-6">
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
          <Field label="Add someone" className="min-w-56 flex-1">
            <Input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@firm.com"
            />
          </Field>
          <Field label="Role" className="w-44">
            <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as OrgRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["admin", "member", "guest"] as OrgRole[]).map((r) => (
                  <SelectItem key={r} value={r}>
                    {ORG_ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button onClick={invite} disabled={inviting || !inviteEmail.trim()}>
            {inviting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}
            Add
          </Button>
          {seats && (
            <span className="ml-auto self-center text-xs text-muted-foreground">
              {seats.available} seat{seats.available === 1 ? "" : "s"} available
            </span>
          )}
        </div>
      )}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Practice group</TableHead>
              <TableHead className="text-right">This month</TableHead>
              {canEdit && <TableHead className="w-10" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.id}>
                <TableCell>
                  <div className="font-medium">{m.name || m.email}</div>
                  <div className="text-xs text-muted-foreground">{m.email}</div>
                  {m.status !== "active" && (
                    <Badge variant="outline" className="mt-1 capitalize">
                      {m.status}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  {canEdit ? (
                    <Select value={m.role} onValueChange={(v) => update(m.id, { role: v })}>
                      <SelectTrigger className="h-8 w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(ORG_ROLE_LABELS) as OrgRole[]).map((r) => (
                          <SelectItem key={r} value={r} title={ORG_ROLE_DESCRIPTIONS[r]}>
                            {ORG_ROLE_LABELS[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    ORG_ROLE_LABELS[m.role]
                  )}
                </TableCell>
                <TableCell>
                  {canEdit ? (
                    <Input
                      defaultValue={m.practiceGroup ?? ""}
                      className="h-8 w-40"
                      onBlur={(e) => {
                        if (e.target.value !== (m.practiceGroup ?? "")) {
                          void update(m.id, { practiceGroup: e.target.value })
                        }
                      }}
                    />
                  ) : (
                    (m.practiceGroup ?? "—")
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatUsageCurrency(m.periodSpend ?? 0)}
                </TableCell>
                {canEdit && (
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(m.id, m.name || m.email || "this person")}
                      aria-label="Remove from firm"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {!members.length && (
              <TableRow>
                <TableCell colSpan={canEdit ? 5 : 4} className="py-8 text-center text-muted-foreground">
                  Nobody on the roster yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

// ---- Matter cost ----

interface BillbackReport {
  period: string
  totalCost: number
  unattributedCost: number
  matters: {
    caseId: string
    caseName: string
    clientName?: string
    clientMatterNumber?: string
    practiceGroup?: string
    cost: number
    runs: number
    people: number
  }[]
  byPracticeGroup: { practiceGroup: string; cost: number; runs: number }[]
}

function currentPeriod(): string {
  const now = new Date()
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`
}

function BillbackPanel() {
  const [period, setPeriod] = React.useState(currentPeriod())
  const [report, setReport] = React.useState<BillbackReport | null>(null)
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    orgRequest<{ report: BillbackReport }>(`/api/org/billback?period=${period}`)
      .then((data) => {
        if (!cancelled) setReport(data.report)
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : "Could not load the report")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [period])

  const periods = React.useMemo(() => {
    const out: string[] = []
    const now = new Date()
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`)
    }
    return out
  }, [])

  const downloadCsv = async () => {
    try {
      // Fetched rather than linked so the Authorization header goes with it —
      // these routes are Bearer-authenticated, and a plain <a href> would 401.
      const res = await fetch(`/api/org/billback?period=${period}&format=csv`, {
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      if (!res.ok) throw new Error("Export failed")
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `ai-cost-${period}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export")
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {periods.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={downloadCsv}>
          <Download className="mr-2 size-4" />
          Export CSV
        </Button>
        {report && (
          <span className="ml-auto text-sm text-muted-foreground">
            Total {formatUsageCurrency(report.totalCost)}
            {report.unattributedCost > 0
              ? ` · ${formatUsageCurrency(report.unattributedCost)} not attached to a ${terms().matter}`
              : ""}
          </span>
        )}
      </div>

      {loading ? (
        <PanelLoading />
      ) : !report?.matters.length ? (
        <EmptyState
          icon={Wallet}
          title={`No ${terms().matter} costs for this period`}
          body={`Agent runs that belong to a ${terms().matter} appear here, with the client and ${terms().matterNumber} so a finance team can recover the cost.`}
        />
      ) : (
        <>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{terms().Matter}</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Practice group</TableHead>
                  <TableHead className="text-right">Runs</TableHead>
                  <TableHead className="text-right">AI cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.matters.map((m) => (
                  <TableRow key={m.caseId}>
                    <TableCell>
                      <div className="font-medium">{m.caseName}</div>
                      {m.clientMatterNumber && (
                        <div className="text-xs text-muted-foreground">{m.clientMatterNumber}</div>
                      )}
                    </TableCell>
                    <TableCell>{m.clientName || "—"}</TableCell>
                    <TableCell>{m.practiceGroup || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.runs}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatUsageCurrency(m.cost)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {report.byPracticeGroup.length > 1 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">By practice group</h3>
              <div className="space-y-2">
                {report.byPracticeGroup.map((g) => (
                  <div key={g.practiceGroup} className="flex items-center gap-3 text-sm">
                    <span className="w-40 shrink-0 truncate">{g.practiceGroup}</span>
                    <Progress
                      value={report.totalCost > 0 ? (g.cost / report.totalCost) * 100 : 0}
                      className="h-2 flex-1"
                    />
                    <span className="w-20 text-right tabular-nums">{formatUsageCurrency(g.cost)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---- Knowledge ----

interface FirmClause {
  id: string
  title: string
  category?: string
  jurisdiction?: string
  position?: string
  body: string
  guidance?: string
  approved: boolean
  usage_count?: number
  orgOwned: boolean
}

interface FirmPrecedent {
  id: string
  title: string
  docType?: string
  jurisdiction?: string
  practiceGroup?: string
  summary?: string
  approved: boolean
  usageCount: number
  addedBy?: string
}

function KnowledgePanel({ canEdit }: { canEdit: boolean }) {
  const [clauses, setClauses] = React.useState<FirmClause[]>([])
  const [precedents, setPrecedents] = React.useState<FirmPrecedent[]>([])
  const [loading, setLoading] = React.useState(true)
  const [tab, setTab] = React.useState<"clauses" | "precedents">("clauses")

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [c, p] = await Promise.all([
        orgRequest<{ clauses: FirmClause[] }>("/api/org/knowledge/clauses"),
        orgRequest<{ precedents: FirmPrecedent[] }>("/api/org/knowledge/precedents"),
      ])
      setClauses(c.clauses)
      setPrecedents(p.precedents)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the library")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  const setApproval = async (kind: "clauses" | "precedents", id: string, approved: boolean) => {
    try {
      await orgRequest(`/api/org/knowledge/${kind}`, {
        method: "PATCH",
        body: JSON.stringify({ id, approved }),
      })
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update")
    }
  }

  if (loading) return <PanelLoading />

  return (
    <div className="space-y-4">
      <div className="flex gap-1">
        {(["clauses", "precedents"] as const).map((t) => (
          <Button key={t} variant={tab === t ? "secondary" : "ghost"} size="sm" onClick={() => setTab(t)}>
            {t === "clauses" ? `Clause bank (${clauses.length})` : `Precedents (${precedents.length})`}
          </Button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Only <strong>approved</strong> entries are retrieved when the agent drafts. An unapproved precedent
        silently carries whatever went wrong in the {terms().matter} it came from, so nothing reaches a draft until a
        person has signed it off.
      </p>

      {tab === "clauses" ? (
        !clauses.length ? (
          <EmptyState
            icon={Scale}
            title="No clauses yet"
            body="Run scripts/seed-firm-clauses.mjs to load the platform starter bank, then edit it into the firm's own positions."
          />
        ) : (
          <div className="space-y-2">
            {clauses.map((c) => (
              <div key={c.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{c.title}</span>
                  {c.category && <Badge variant="outline">{c.category}</Badge>}
                  {c.position && (
                    <Badge variant={c.position === "favorable" ? "default" : "secondary"}>{c.position}</Badge>
                  )}
                  {!c.orgOwned && <Badge variant="outline">platform default</Badge>}
                  <div className="ml-auto flex items-center gap-2">
                    {c.approved ? (
                      <Badge className="gap-1">
                        <Check className="size-3" /> approved
                      </Badge>
                    ) : (
                      <Badge variant="outline">draft</Badge>
                    )}
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setApproval("clauses", c.id, !c.approved)}
                      >
                        {c.approved ? "Unapprove" : "Approve"}
                      </Button>
                    )}
                  </div>
                </div>
                {c.guidance && <p className="mt-1 text-xs text-muted-foreground">{c.guidance}</p>}
                <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{c.body}</p>
              </div>
            ))}
          </div>
        )
      ) : !precedents.length ? (
        <EmptyState
          icon={Scale}
          title="No precedents yet"
          body={`Promote a good document from a ${terms().matter}'s vault to make it available across the firm when drafting.`}
        />
      ) : (
        <div className="space-y-2">
          {precedents.map((p) => (
            <div key={p.id} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.title}</span>
                {p.docType && <Badge variant="outline">{p.docType}</Badge>}
                {p.jurisdiction && <Badge variant="outline">{p.jurisdiction}</Badge>}
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">used {p.usageCount}×</span>
                  {p.approved ? (
                    <Badge className="gap-1">
                      <Check className="size-3" /> approved
                    </Badge>
                  ) : (
                    <Badge variant="outline">awaiting approval</Badge>
                  )}
                  {canEdit && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setApproval("precedents", p.id, !p.approved)}
                    >
                      {p.approved ? "Unapprove" : "Approve"}
                    </Button>
                  )}
                </div>
              </div>
              {p.summary && <p className="mt-1 text-sm text-muted-foreground">{p.summary}</p>}
              {p.addedBy && <p className="mt-1 text-xs text-muted-foreground">Proposed by {p.addedBy}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- Security ----

interface WallRow {
  id: string
  caseId: string
  caseName: string
  blockedUsers: { id: string; name: string; email: string }[]
  allowedUsers: { id: string; name: string; email: string }[]
  reason: string
}

function SecurityPanel({ canEdit, onSaved }: { canEdit: boolean; onSaved: () => Promise<void> }) {
  const { org } = useOrg()
  const [walls, setWalls] = React.useState<WallRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [ssoDomains, setSsoDomains] = React.useState((org?.security?.ssoDomains ?? []).join(", "))
  const [retention, setRetention] = React.useState(String(org?.security?.transcriptRetentionDays ?? 0))
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    orgRequest<{ walls: WallRow[] }>("/api/org/walls")
      .then((d) => setWalls(d.walls))
      .catch(() => setWalls([]))
      .finally(() => setLoading(false))
  }, [])

  const savePolicy = async () => {
    setSaving(true)
    try {
      await orgRequest("/api/org", {
        method: "PATCH",
        body: JSON.stringify({
          security: {
            ssoDomains: ssoDomains
              .split(",")
              .map((d) => d.trim().toLowerCase())
              .filter(Boolean),
            transcriptRetentionDays: Number(retention) || 0,
          },
        }),
      })
      await onSaved()
      toast.success("Security policy saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  const removeWall = async (caseId: string, caseName: string) => {
    if (!window.confirm(`Remove the ethical wall on ${caseName}?`)) return
    try {
      await orgRequest(`/api/org/walls?caseId=${encodeURIComponent(caseId)}`, { method: "DELETE" })
      setWalls((w) => w.filter((x) => x.caseId !== caseId))
      toast.success("Wall removed")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove")
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-medium">Ethical walls</h2>
          <p className="text-xs text-muted-foreground">
            A wall screens named people out of a {terms().matter}. It is a deny rule evaluated <em>after</em> every allow
            path, including the {terms().matter}&rsquo;s own owner, so nobody can step around a conflicts screen by
            granting themselves access.
          </p>
        </div>

        {loading ? (
          <PanelLoading />
        ) : !walls.length ? (
          <EmptyState
            icon={ShieldAlert}
            title="No walls in place"
            body={`Put one up from a ${terms().matter}'s collaboration settings when a conflicts screen is required.`}
          />
        ) : (
          <div className="space-y-2">
            {walls.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-2 rounded-md border p-3">
                <span className="font-medium">{w.caseName || w.caseId}</span>
                {w.allowedUsers.length > 0 ? (
                  <Badge variant="secondary">allowlist: {w.allowedUsers.length} admitted</Badge>
                ) : (
                  <Badge variant="secondary">{w.blockedUsers.length} screened out</Badge>
                )}
                {w.reason && <span className="text-xs text-muted-foreground">{w.reason}</span>}
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto text-muted-foreground hover:text-destructive"
                    onClick={() => removeWall(w.caseId, w.caseName)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <Separator />

      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-medium">Policy</h2>
          <p className="text-xs text-muted-foreground">
            Data region is {org?.dataRegion?.toUpperCase() ?? "US"} and is set with the plan.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SSO email domains" hint="Comma separated. People with these domains join this firm on sign-in.">
            <Input
              value={ssoDomains}
              onChange={(e) => setSsoDomains(e.target.value)}
              disabled={!canEdit}
              placeholder="firm.com, firm.co.uk"
            />
          </Field>
          <Field label="Transcript retention (days)" hint="0 keeps agent transcripts indefinitely.">
            <Input
              type="number"
              min={0}
              value={retention}
              onChange={(e) => setRetention(e.target.value)}
              disabled={!canEdit}
            />
          </Field>
        </div>

        {canEdit && (
          <Button onClick={savePolicy} disabled={saving} variant="secondary">
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save policy
          </Button>
        )}
      </section>
    </div>
  )
}

// ---- Small shared pieces ----

function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string
  hint?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function StatCard({
  label,
  value,
  hint,
  danger,
}: {
  label: string
  value: string
  hint?: string
  danger?: boolean
}) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold capitalize tabular-nums", danger && "text-destructive")}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

function PanelLoading() {
  return (
    <div className="flex h-32 items-center justify-center text-muted-foreground">
      <Loader2 className="mr-2 size-4 animate-spin" /> Loading…
    </div>
  )
}

function EmptyState({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof Users
  title: string
  body: string
}) {
  return (
    <div className="rounded-lg border border-dashed py-10 text-center">
      <Icon className="mx-auto mb-3 size-8 text-muted-foreground" />
      <p className="font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{body}</p>
    </div>
  )
}
