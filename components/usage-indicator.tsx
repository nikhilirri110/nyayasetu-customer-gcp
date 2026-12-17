"use client"

import { useUser } from "@/components/user-context"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { formatUsageCurrency, displayUsageLimit } from "@/lib/billing/usage-display"

const RADIUS = 10
const VIEWBOX = 24
const CENTER = 12
const STROKE_WIDTH = 2.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

function usageFraction(amount: number, limit: number): number {
  if (amount <= 0 || !isFinite(limit) || limit <= 0) return 0
  const fraction = amount / limit
  // If non-zero but rounds to 0%, show at least 1%
  return Math.max(Math.min(fraction, 1), 0.01)
}

function getUsageColor(fraction: number): string {
  if (fraction >= 0.9) return "text-red-500"
  if (fraction >= 0.7) return "text-amber-500"
  if (fraction >= 0.4) return "text-yellow-500"
  return "text-emerald-500"
}

/** "/ $100" or "/ ∞" for an unlimited account. Doubled via displayUsageLimit to
 *  match the customer-visible markup used everywhere else spend is shown
 *  (Settings > Usage) — this meter must never show the raw internal cost. */
function formatLimit(limit: number): string {
  if (!isFinite(limit)) return "∞"
  const display = displayUsageLimit(limit)
  return `$${display % 1 === 0 ? display : display.toFixed(2)}`
}

function UsageRing({ fraction, size = 28 }: { fraction: number; size?: number }) {
  const dashOffset = CIRCUMFERENCE * (1 - fraction)
  const color = getUsageColor(fraction)

  return (
    <svg
      aria-label="Usage indicator"
      height={size}
      role="img"
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      width={size}
    >
      <circle
        cx={CENTER}
        cy={CENTER}
        fill="none"
        r={RADIUS}
        className="stroke-muted-foreground/20"
        strokeWidth={STROKE_WIDTH}
      />
      <circle
        cx={CENTER}
        cy={CENTER}
        fill="none"
        r={RADIUS}
        className={`${color} transition-all duration-700 ease-out`}
        stroke="currentColor"
        strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
        strokeWidth={STROKE_WIDTH}
        style={{ transformOrigin: "center", transform: "rotate(-90deg)" }}
      />
    </svg>
  )
}

export function UsageIndicator() {
  // This month's spend vs. the user's effective cap (admin-managed; see
  // global/limits + users.monthly_cap). The localStorage limit is gone — the cap
  // is now server-enforced, so the meter must reflect the real value.
  const { isRefreshing, periodSpend, effectiveLimit, isOverCap } = useUser()
  const unlimited = !isFinite(effectiveLimit)
  const amount = periodSpend
  const fraction = usageFraction(amount, effectiveLimit)
  const color = unlimited ? "text-emerald-500" : getUsageColor(fraction)
  const limitLabel = formatLimit(effectiveLimit)

  return (
    <>
      {/* Expanded view — compact line + sleek full-width bar */}
      <div className="group-data-[collapsible=icon]:hidden px-3 pb-2">
        <div className="group/usage flex flex-col gap-1.5 px-0.5 py-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`flex items-center gap-1.5 text-[11px] tabular-nums ${
                isOverCap ? "text-red-500" : "text-muted-foreground/80"
              }`}
              title={unlimited ? "Unlimited spending" : "This month's spend vs. your monthly limit"}
            >
              {unlimited ? (
                <span>{formatUsageCurrency(amount)} <span className="text-muted-foreground/40">/ Unlimited</span></span>
              ) : (
                <span>{formatUsageCurrency(amount)} <span className="text-muted-foreground/40">/ {limitLabel}</span></span>
              )}
            </span>
            {isRefreshing && (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
            )}
          </div>
          {/* Sleek full-width progress bar */}
          <div className="h-[3px] w-full rounded-full bg-muted-foreground/15 overflow-hidden">
            <div
              className={`h-full rounded-full ${color} bg-current transition-all duration-700 ease-out`}
              style={{ width: `${Math.min(Math.round(fraction * 100), 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Collapsed view — circular ring with tooltip */}
      <div className="hidden group-data-[collapsible=icon]:flex justify-center pb-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="flex items-center justify-center rounded-md p-1.5 hover:bg-sidebar-accent transition-colors"
            >
              <UsageRing fraction={fraction} size={28} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-[10px]">This month</span>
              <span className={`font-semibold tabular-nums ${color}`}>
                {formatUsageCurrency(amount)} / {unlimited ? "Unlimited" : limitLabel}
              </span>
              {isOverCap && <span className="text-red-500 text-[10px]">Limit reached</span>}
            </div>
          </TooltipContent>
        </Tooltip>
      </div>
    </>
  )
}
