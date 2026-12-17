import { describe, expect, it } from 'vitest'
import { buildUsageSummary } from '@/lib/usage-summary'

// Fixed clock: August 2026. usage-limits period math is UTC calendar month.
const NOW = new Date('2026-08-14T12:00:00Z')
const LIMITS = { monthlyCapUsd: 100, perRunCapUsd: 0, currency: 'USD' }

describe('buildUsageSummary', () => {
  it('doubles spend and limit for display (2x markup)', () => {
    const s = buildUsageSummary(
      { usage_period: 4.12, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s).toEqual({
      periodSpend: 8.24,
      limit: 200,
      unlimited: false,
      isOverCap: false,
      period: '2026-08',
    })
  })

  it('reports $0 spend when usage_period_start is a previous month (lazy reset, read-only)', () => {
    const s = buildUsageSummary(
      { usage_period: 55, usage_period_start: '2026-07-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.periodSpend).toBe(0)
    expect(s.isOverCap).toBe(false)
  })

  it('uses the per-user monthly_cap override when positive', () => {
    const s = buildUsageSummary(
      { usage_period: 10, usage_period_start: '2026-08-01', monthly_cap: 500, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.limit).toBe(1000)
  })

  it('unlimited users get limit null and never over-cap', () => {
    const s = buildUsageSummary(
      { usage_period: 9999, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: true },
      { limits: LIMITS, now: NOW },
    )
    expect(s.limit).toBeNull()
    expect(s.unlimited).toBe(true)
    expect(s.isOverCap).toBe(false)
  })

  it('flags over-cap on the internal comparison (spend >= cap), matching enforceQuota', () => {
    const s = buildUsageSummary(
      { usage_period: 100, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.isOverCap).toBe(true)
    expect(s.periodSpend).toBe(200)
    expect(s.limit).toBe(200)
  })

  it('rounds display values to 2 decimals', () => {
    const s = buildUsageSummary(
      { usage_period: 0.005, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.periodSpend).toBe(0.01)
  })
})
