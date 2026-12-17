const MARKUP_MULTIPLIER = 2

export function customerVisibleUsage(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  return value * MARKUP_MULTIPLIER
}

export function formatUsageCurrency(value: number): string {
  const display = customerVisibleUsage(value)
  if (display <= 0) return "$0.00"
  if (display < 0.01) return "<$0.01"
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(display)
}

export function displayUsageLimit(value: number): number {
  if (!Number.isFinite(value)) return Infinity
  if (value <= 0) return 0
  return value * MARKUP_MULTIPLIER
}
