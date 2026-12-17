"use client"

// Connectors settings panel (Gmail, Google Calendar, Outlook Mail, Outlook
// Calendar) — toggles drive an incremental OAuth2 consent popup (separate
// from the "Continue with Google/Microsoft" login flows) and reflect the
// server's actual connection state, never an optimistic local flip. See
// app/api/connectors/*, lib/google-connectors.ts, lib/microsoft-connectors.ts.

import * as React from "react"
import { AlertTriangle, Check, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { pb } from "@/lib/pocketbase"
import { cn } from "@/lib/utils"
import {
  GmailIcon,
  GoogleCalendarIcon,
  GoogleDriveIcon,
  GoogleMeetIcon,
  GoogleSheetsIcon,
  OneDriveIcon,
  OutlookCalendarIcon,
  OutlookMailIcon,
  TeamsIcon,
  DocuSignIcon,
} from "@/components/icons/connector-icons"

type ConnectorVendor = "google" | "microsoft" | "docusign"

type ConnectorProviderId =
  | "gmail"
  | "google_calendar"
  | "google_meet"
  | "google_drive"
  | "google_sheets"
  | "outlook_mail"
  | "outlook_calendar"
  | "microsoft_files"
  | "teams_messages"
  | "docusign"

type ConnectorStatus = {
  provider: ConnectorProviderId
  account_email?: string
  connected_at?: string
  /** The vendor revoked this grant; only the user can fix it by reconnecting. */
  needs_reconnect?: boolean
  last_error?: string
}

const CONNECTOR_DEFS: Array<{
  provider: ConnectorProviderId
  vendor: ConnectorVendor
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  disabled?: boolean
  statusLabel?: string
}> = [
  {
    provider: "gmail",
    vendor: "google",
    title: "Gmail",
    description: "Let LISA read, draft, and send from this Gmail account.",
    icon: GmailIcon,
  },
  {
    provider: "google_calendar",
    vendor: "google",
    title: "Google Calendar",
    description: "Let LISA read and manage events on this Google Calendar.",
    icon: GoogleCalendarIcon,
  },
  {
    provider: "google_meet",
    vendor: "google",
    title: "Google Meet",
    description: "Let LISA create and manage Meet spaces, recordings, and transcripts.",
    icon: GoogleMeetIcon,
  },
  {
    provider: "google_drive",
    vendor: "google",
    title: "Google Drive",
    description: "Let LISA read and manage files in this Google Drive.",
    icon: GoogleDriveIcon,
  },
  {
    provider: "google_sheets",
    vendor: "google",
    title: "Google Sheets",
    description: "Let LISA read and update spreadsheets in this Google account.",
    icon: GoogleSheetsIcon,
  },
  {
    provider: "outlook_mail",
    vendor: "microsoft",
    title: "Outlook Mail",
    description: "Let LISA read, draft, and send from this Outlook account.",
    icon: OutlookMailIcon,
  },
  {
    provider: "outlook_calendar",
    vendor: "microsoft",
    title: "Outlook Calendar",
    description: "Let LISA read and manage events on this Outlook Calendar.",
    icon: OutlookCalendarIcon,
  },
  {
    provider: "microsoft_files",
    vendor: "microsoft",
    title: "OneDrive & SharePoint",
    description: "Let LISA read and manage files you can access in Microsoft 365.",
    icon: OneDriveIcon,
  },
  {
    provider: "teams_messages",
    vendor: "microsoft",
    title: "Teams Messages",
    description: "Let LISA read Teams chats and channel messages you can access.",
    icon: TeamsIcon,
  },
  {
    provider: "docusign",
    vendor: "docusign",
    title: "DocuSign eSignature",
    description: "Let LISA send contracts and agreements for signature via your DocuSign account.",
    icon: DocuSignIcon,
  },
]

const VENDOR_BY_PROVIDER: Record<ConnectorProviderId, ConnectorVendor> = {
  gmail: "google",
  google_calendar: "google",
  google_meet: "google",
  google_drive: "google",
  google_sheets: "google",
  outlook_mail: "microsoft",
  outlook_calendar: "microsoft",
  microsoft_files: "microsoft",
  teams_messages: "microsoft",
  docusign: "docusign",
}

const VENDOR_LABELS: Record<ConnectorVendor, string> = {
  google: "Google",
  microsoft: "Microsoft",
  docusign: "DocuSign",
}

const PROVIDER_LABELS: Record<ConnectorProviderId, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  google_meet: "Google Meet",
  google_drive: "Google Drive",
  google_sheets: "Google Sheets",
  outlook_mail: "Outlook Mail",
  outlook_calendar: "Outlook Calendar",
  microsoft_files: "OneDrive & SharePoint",
  teams_messages: "Teams Messages",
  docusign: "DocuSign",
}

function providerLabel(provider: ConnectorProviderId) {
  return PROVIDER_LABELS[provider]
}

export function ConnectorsPanel() {
  const [connectors, setConnectors] = React.useState<ConnectorStatus[]>([])
  const [loading, setLoading] = React.useState(false)
  const [pendingProvider, setPendingProvider] = React.useState<ConnectorProviderId | null>(null)

  const loadConnectors = React.useCallback(async () => {
    if (!pb.authStore.isValid) return
    setLoading(true)
    try {
      const res = await fetch("/api/connectors", {
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      const data = await res.json().catch(() => null)
      setConnectors(Array.isArray(data?.connectors) ? data.connectors : [])
    } catch {
      setConnectors([])
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void loadConnectors()
  }, [loadConnectors])

  // On-open health check. A connector row exists whether or not its refresh
  // token still works, so without this a revoked grant renders as a healthy
  // green toggle. The route only probes already-expired tokens, so this is
  // usually a no-op round trip. Refresh the list afterwards only if something
  // actually needs reconnecting, to avoid a pointless second fetch.
  React.useEffect(() => {
    if (!pb.authStore.isValid) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch("/api/connectors/health", {
          method: "POST",
          headers: { Authorization: `Bearer ${pb.authStore.token}` },
        })
        const data = await res.json().catch(() => null)
        if (!cancelled && res.ok && Array.isArray(data?.needsReconnect) && data.needsReconnect.length) {
          await loadConnectors()
        }
      } catch {
        // Health is advisory — the panel still renders from the row data.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadConnectors])

  // The OAuth popup posts a result back once the provider redirects to our callback.
  React.useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return
      const data = event.data as { type?: string; ok?: boolean; provider?: ConnectorProviderId } | null
      if (!data || data.type !== "lisa-connector-result") return
      if (data.ok && data.provider) {
        toast.success(`${providerLabel(data.provider)} connected`)
      } else {
        toast.error("Could not connect. Please try again.")
      }
      setPendingProvider(null)
      void loadConnectors()
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [loadConnectors])

  const connectProvider = React.useCallback(
    async (provider: ConnectorProviderId) => {
      setPendingProvider(provider)
      const vendor = VENDOR_BY_PROVIDER[provider]
      try {
        const res = await fetch(`/api/connectors/${vendor}/authorize?provider=${provider}`, {
          headers: { Authorization: `Bearer ${pb.authStore.token}` },
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data?.url) {
          toast.error(data?.error || `Could not start the ${VENDOR_LABELS[vendor]} connection`)
          setPendingProvider(null)
          return
        }
        const popup = window.open(
          data.url,
          `lisa_connector_${vendor}`,
          "width=500,height=650,menubar=no,toolbar=no,location=no,status=no"
        )
        if (!popup) {
          toast.error("Popup blocked — allow popups for this site and try again")
          setPendingProvider(null)
          return
        }
        // Fallback if the popup closes without ever posting a message (e.g. the
        // user just closes it) — the message listener above handles the happy path.
        const timer = window.setInterval(() => {
          if (popup.closed) {
            window.clearInterval(timer)
            setPendingProvider((current) => (current === provider ? null : current))
            void loadConnectors()
          }
        }, 500)
      } catch (error: any) {
        toast.error(error?.message || `Could not start the ${VENDOR_LABELS[vendor]} connection`)
        setPendingProvider(null)
      }
    },
    [loadConnectors]
  )

  const disconnectProvider = React.useCallback(
    async (provider: ConnectorProviderId) => {
      setPendingProvider(provider)
      try {
        const res = await fetch(`/api/connectors/${provider}/disconnect`, {
          method: "POST",
          headers: { Authorization: `Bearer ${pb.authStore.token}` },
        })
        const data = await res.json().catch(() => ({}) as { error?: string })
        if (!res.ok) {
          toast.error(data?.error || "Could not disconnect")
          return
        }
        toast.success(`${providerLabel(provider)} disconnected`)
        await loadConnectors()
      } catch (error: any) {
        toast.error(error?.message || "Could not disconnect")
      } finally {
        setPendingProvider(null)
      }
    },
    [loadConnectors]
  )

  const toggleConnector = (provider: ConnectorProviderId, next: boolean) => {
    if (pendingProvider) return
    if (next) void connectProvider(provider)
    else void disconnectProvider(provider)
  }

  return (
    <>
      <div className="px-5 pb-4 pt-5">
        <h2 className="text-base font-semibold tracking-tight">Connectors</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Connect Google and Microsoft apps to your account so LISA can act on your behalf. You can disconnect anytime.
        </p>
      </div>
      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
        {CONNECTOR_DEFS.map((def) => {
          const record = connectors.find((item) => item.provider === def.provider)
          const connected = Boolean(record)
          // A revoked grant still has a row, so `connected` alone would render
          // a healthy green toggle over an account LISA can no longer use.
          const needsReconnect = Boolean(record?.needs_reconnect)
          const busy = pendingProvider === def.provider
          const Icon = def.icon
          return (
            <div
              key={def.provider}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-4",
                needsReconnect && "border-amber-500/40 bg-amber-500/5"
              )}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-background">
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="truncate text-sm font-medium">{def.title}</div>
                    {needsReconnect ? (
                      <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                        Reconnect needed
                      </span>
                    ) : def.statusLabel ? (
                      <span className="shrink-0 rounded-full border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {def.statusLabel}
                      </span>
                    ) : null}
                  </div>
                  {busy ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <Switch
                      checked={connected}
                      disabled={loading || def.disabled}
                      onCheckedChange={(next) => toggleConnector(def.provider, next)}
                    />
                  )}
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{def.description}</p>
                {connected && record?.account_email ? (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    {needsReconnect ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <Check className="h-3.5 w-3.5 text-primary" />
                    )}
                    <span className="truncate">{record.account_email}</span>
                  </div>
                ) : null}
                {needsReconnect ? (
                  <div className="mt-2">
                    <p className="text-xs leading-5 text-amber-600 dark:text-amber-400">
                      {/* Explicit {" "} — JSX strips the newline-adjacent space
                          and renders "Gmailrevoked". */}
                      {providerLabel(def.provider)}{" "}revoked LISA&apos;s access. Reconnect to restore it.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2 h-7 px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => void connectProvider(def.provider)}
                    >
                      Reconnect
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
