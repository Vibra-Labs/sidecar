const DAY_MS: number = 24 * 60 * 60 * 1000;
const ANNUAL_THRESHOLD_MS: number = 60 * DAY_MS;

export interface BillingPeriod {
  periodStart: Date | null;
  periodEnd: Date | null;
}

// Adds whole months in UTC, clamping the day to the target month's length (Jan 31 + 1 -> Feb 28).
function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = date.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInMonth = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, daysInMonth));
  return result;
}

/**
 * The billing period that contains `now`. Stripe renews currentPeriodEnd for paid plans,
 * but manually granted plans keep their first period forever, which would freeze AI usage
 * counters on an old period. A stale period is rolled forward by its own cycle length.
 */
export function currentBillingPeriod(start: Date | null, end: Date | null, now: Date = new Date()): BillingPeriod {
  if (!end) return { periodStart: start, periodEnd: null };
  if (end > now) return { periodStart: start, periodEnd: end };

  const cycleMonths: number = start && end.getTime() - start.getTime() > ANNUAL_THRESHOLD_MS ? 12 : 1;
  let cycles: number = 1;
  while (addMonths(end, cycles * cycleMonths) <= now) {
    cycles += 1;
  }
  return {
    periodStart: addMonths(end, (cycles - 1) * cycleMonths),
    periodEnd: addMonths(end, cycles * cycleMonths),
  };
}
