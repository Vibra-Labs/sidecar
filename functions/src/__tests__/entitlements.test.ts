import { isPremiumProfile } from '../services/entitlements';
import { UserProfile } from '../dao/firestore';

const profile = (subscription: Record<string, unknown> | undefined, email = 'a@b.com'): UserProfile =>
  ({ userId: 'u1', email, subscription } as unknown as UserProfile);

describe('isPremiumProfile', () => {
  test('returns false for null profile or missing subscription', () => {
    expect(isPremiumProfile(null)).toBe(false);
    expect(isPremiumProfile(undefined)).toBe(false);
    expect(isPremiumProfile(profile(undefined))).toBe(false);
  });

  test.each(['active', 'trialing', 'past_due', 'ACTIVE'])('professional plan with status %s is premium', (status) => {
    expect(isPremiumProfile(profile({ plan: 'professional', status }))).toBe(true);
  });

  test.each(['professional-annual', 'pro-monthly', 'premium', 'Premium Annual'])('plan "%s" counts as pro', (plan) => {
    expect(isPremiumProfile(profile({ plan, status: 'active' }))).toBe(true);
  });

  test.each(['canceled', 'inactive', 'incomplete', 'unpaid', ''])('professional plan with status %s is not premium', (status) => {
    expect(isPremiumProfile(profile({ plan: 'professional', status }))).toBe(false);
  });

  test('free plan is never premium', () => {
    expect(isPremiumProfile(profile({ plan: 'free', status: 'active' }))).toBe(false);
  });

  test('intro_active status with professional plan is premium', () => {
    expect(isPremiumProfile(profile({ plan: 'professional', status: 'intro_active' }))).toBe(true);
  });

  test('weekly-pass is premium only while active', () => {
    expect(isPremiumProfile(profile({ plan: 'weekly-pass', status: 'active' }))).toBe(true);
    expect(isPremiumProfile(profile({ plan: 'weekly-pass', status: 'expired' }))).toBe(false);
  });

  test('does not grant premium based on hardcoded email', () => {
    expect(isPremiumProfile(profile({ plan: 'free', status: 'inactive' }, 'owner@example.com'))).toBe(false);
  });
});
