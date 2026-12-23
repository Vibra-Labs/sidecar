import { currentBillingPeriod } from '../utils/billingPeriod';

const d = (iso: string): Date => new Date(iso);

describe('currentBillingPeriod', () => {
  it('keeps a period that has not ended yet', () => {
    const period = currentBillingPeriod(d('2026-10-05T16:05:30Z'), d('2026-11-05T16:05:30Z'), d('2026-10-23T00:00:00Z'));
    expect(period).toEqual({ periodStart: d('2026-10-05T16:05:30Z'), periodEnd: d('2026-11-05T16:05:30Z') });
  });

  it('rolls a stale monthly period (manually granted plan) forward to the one containing now', () => {
    // Real case: plan granted Jan 5 2026, never renewed by Stripe
    const period = currentBillingPeriod(d('2026-01-05T16:05:30Z'), d('2026-02-05T16:05:30Z'), d('2026-10-23T00:00:00Z'));
    expect(period).toEqual({ periodStart: d('2026-10-05T16:05:30Z'), periodEnd: d('2026-11-05T16:05:30Z') });
  });

  it('starts a new period exactly at the old end', () => {
    const period = currentBillingPeriod(d('2026-01-05T00:00:00Z'), d('2026-02-05T00:00:00Z'), d('2026-02-05T00:00:00Z'));
    expect(period).toEqual({ periodStart: d('2026-02-05T00:00:00Z'), periodEnd: d('2026-03-05T00:00:00Z') });
  });

  it('rolls an annual period forward by whole years', () => {
    const period = currentBillingPeriod(d('2024-03-01T00:00:00Z'), d('2025-03-01T00:00:00Z'), d('2026-10-23T00:00:00Z'));
    expect(period).toEqual({ periodStart: d('2026-03-01T00:00:00Z'), periodEnd: d('2027-03-01T00:00:00Z') });
  });

  it('clamps month-end anchors instead of drifting into the next month', () => {
    const period = currentBillingPeriod(d('2026-01-31T00:00:00Z'), d('2026-02-28T00:00:00Z'), d('2026-04-10T00:00:00Z'));
    // Anchored on the original end (Feb 28): Mar 28 -> Apr 28
    expect(period).toEqual({ periodStart: d('2026-03-28T00:00:00Z'), periodEnd: d('2026-04-28T00:00:00Z') });
  });

  it('falls back to a monthly cycle when the start is missing', () => {
    const period = currentBillingPeriod(null, d('2026-02-05T00:00:00Z'), d('2026-10-23T00:00:00Z'));
    expect(period).toEqual({ periodStart: d('2026-10-05T00:00:00Z'), periodEnd: d('2026-11-05T00:00:00Z') });
  });

  it('returns nulls when there is no end date', () => {
    expect(currentBillingPeriod(null, null, d('2026-10-23T00:00:00Z'))).toEqual({ periodStart: null, periodEnd: null });
  });
});
