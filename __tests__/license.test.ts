// Nyaya Setu licenses: expiry and the monthly AI budget put a firm on hold.
import { describe, expect, it } from 'vitest';
import { budgetUsd, holdMessage, istMonthStart, istToday, licenseHold, meteredCostUsd, normaliseLicense } from '@/lib/os/license';

const L = normaliseLicense({ seats: 10, expires_on: '2027-02-08', budget_inr: 8400, inr_per_usd: 84, features: { voice: true, causelists: true } });

describe('licenseHold', () => {
  it('is expired only after the expiry day', () => {
    expect(licenseHold(L, 0, 100, '2027-02-08')).toBe('');
    expect(licenseHold(L, 0, 100, '2027-02-09')).toBe('expired');
  });
  it('is on budget hold once spend reaches a cap above zero', () => {
    expect(licenseHold(L, 100, 100, '2026-11-08')).toBe('budget');
    expect(licenseHold(L, 99.99, 100, '2026-11-08')).toBe('');
    expect(licenseHold(L, 5000, 0, '2026-11-08')).toBe('');
  });
  it('treats no license and no expiry as no hold', () => {
    expect(licenseHold(undefined, 0, 0, '2030-01-01')).toBe('');
    expect(licenseHold(normaliseLicense({ seats: 3 }), 0, 0, '2030-01-01')).toBe('');
  });
});

describe('money and dates', () => {
  it('converts the rupee budget to dollars at the firm rate', () => {
    expect(budgetUsd(L)).toBe(100);
    expect(budgetUsd(normaliseLicense({ budget_inr: 25000 }))).toBe(297.62);
  });
  it('rolls the month over at midnight in India', () => {
    expect(istToday(new Date('2026-11-30T19:00:00Z'))).toBe('2026-12-01');
    expect(istMonthStart(new Date('2026-11-30T19:00:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(istMonthStart(new Date('2026-11-30T18:00:00Z')).toISOString()).toBe('2026-10-31T18:30:00.000Z');
  });
  it('prices metered voice and transcription when the row has no cost', () => {
    expect(meteredCostUsd([{ kind: 'transcribe_seconds', quantity: 600, cost_usd: 0 }, { kind: 'voice_seconds', quantity: 120, cost_usd: 0 }, { kind: 'other', quantity: 5, cost_usd: 1.5 }])).toBeCloseTo(0.05 + 0.06 + 1.5, 5);
  });
  it('names the reason in plain words', () => {
    expect(holdMessage('expired', L)).toBe("This firm's Nyaya Setu license ended on 8 February 2027. Ask CouncilGPT to renew it.");
    expect(holdMessage('budget', L, new Date('2026-11-08T10:00:00Z'))).toBe("This firm's AI budget for November is used. Ask CouncilGPT to raise it.");
  });
});
