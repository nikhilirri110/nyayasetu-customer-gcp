"use client"

import * as React from "react"
import { pb } from "@/lib/pocketbase"
import { defaultCapabilities, type CapabilitiesConfig, type CapabilityId } from "@/lib/capabilities/capabilities"

type CapabilitiesContextValue = {
  capabilities: CapabilitiesConfig
  loading: boolean
  refreshCapabilities: () => Promise<void>
  setCapability: (id: CapabilityId, enabled: boolean) => Promise<void>
  isCapabilityEnabled: (id: CapabilityId) => boolean
}

const CapabilitiesContext = React.createContext<CapabilitiesContextValue | null>(null)

export function CapabilitiesProvider({ children }: { children: React.ReactNode }) {
  const [capabilities, setCapabilities] = React.useState<CapabilitiesConfig>(() => defaultCapabilities())
  const [loading, setLoading] = React.useState(false)

  const refreshCapabilities = React.useCallback(async () => {
    if (!pb.authStore.isValid) return
    setLoading(true)
    try {
      const res = await fetch("/api/capabilities", {
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.capabilities) setCapabilities(data.capabilities)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void refreshCapabilities()
  }, [refreshCapabilities])

  const setCapability = React.useCallback(
    async (id: CapabilityId, enabled: boolean) => {
      const res = await fetch("/api/capabilities", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${pb.authStore.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id, enabled }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || "Could not update capability")
      if (data?.capabilities) setCapabilities(data.capabilities)
    },
    []
  )

  const isCapabilityEnabled = React.useCallback(
    (id: CapabilityId) => capabilities[id] !== false,
    [capabilities]
  )

  return (
    <CapabilitiesContext.Provider value={{ capabilities, loading, refreshCapabilities, setCapability, isCapabilityEnabled }}>
      {children}
    </CapabilitiesContext.Provider>
  )
}

export function useCapabilities() {
  const value = React.useContext(CapabilitiesContext)
  if (!value) {
    return {
      capabilities: defaultCapabilities(),
      loading: false,
      refreshCapabilities: async () => undefined,
      setCapability: async () => undefined,
      isCapabilityEnabled: (id: CapabilityId) => defaultCapabilities()[id] !== false,
    }
  }
  return value
}
