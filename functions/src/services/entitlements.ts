import type { UserProfile } from '../dao/firestore';

const PREMIUM_STATUSES: readonly string[] = ['active', 'trialing', 'past_due', 'intro_active'];

function isProPlan(plan: string, subscription: Record<string, unknown>): boolean {
  return plan.includes('professional')
    || plan === 'pro'
    || plan.startsWith('pro-')
    || plan.includes('premium')
    || subscription.isPremium === true;
}

/**
 * Single source of truth for "does this profile have premium entitlements".
 * Pure function of the stored profile; beta overrides are resolved by the DAO
 * via the betaUsers collection, never by hardcoded emails.
 */
export function isPremiumProfile(profile: UserProfile | null | undefined): boolean {
  const subscription = profile?.subscription;
  if (!subscription) return false;

  const status = String(subscription.status || '').toLowerCase();
  const plan = String(subscription.plan || '').toLowerCase();

  if (plan === 'weekly-pass') {
    return status === 'active';
  }

  return PREMIUM_STATUSES.includes(status) && isProPlan(plan, subscription);
}
