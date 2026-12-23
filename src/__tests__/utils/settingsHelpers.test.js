import { needsReconnect, getUsagePercent, getSubscriptionTone } from '../../utils/settingsHelpers';

describe('needsReconnect', () => {
  it('flags invalid accounts and accounts that need re-auth', () => {
    expect(needsReconnect({ status: 'invalid' })).toBe(true);
    expect(needsReconnect({ needsReauth: true })).toBe(true);
  });

  it('treats healthy or missing accounts as fine', () => {
    expect(needsReconnect({ status: 'active' })).toBe(false);
    expect(needsReconnect({ needsReauth: false })).toBe(false);
    expect(needsReconnect(null)).toBe(false);
    expect(needsReconnect(undefined)).toBe(false);
  });
});

describe('getUsagePercent', () => {
  it('returns the share of the limit used', () => {
    expect(getUsagePercent(5, 20)).toBe(25);
  });

  it('clamps to 0..100', () => {
    expect(getUsagePercent(30, 20)).toBe(100);
    expect(getUsagePercent(-3, 20)).toBe(0);
  });

  it('returns 0 for missing or zero limits', () => {
    expect(getUsagePercent(5, 0)).toBe(0);
    expect(getUsagePercent(5, undefined)).toBe(0);
    expect(getUsagePercent(undefined, 10)).toBe(0);
  });
});

describe('getSubscriptionTone', () => {
  it('maps Stripe statuses to badge tones', () => {
    expect(getSubscriptionTone('active')).toBe('success');
    expect(getSubscriptionTone('trialing')).toBe('accent');
    expect(getSubscriptionTone('past_due')).toBe('warning');
    expect(getSubscriptionTone('unpaid')).toBe('danger');
    expect(getSubscriptionTone('canceled')).toBe('plain');
  });

  it('is case-insensitive and tolerates missing status', () => {
    expect(getSubscriptionTone('ACTIVE')).toBe('success');
    expect(getSubscriptionTone(undefined)).toBe('plain');
  });
});
