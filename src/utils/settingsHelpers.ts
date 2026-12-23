// Small pure helpers for the Settings page and its billing card

interface ReconnectableAccount {
  status?: string;
  needsReauth?: boolean;
}

export type BadgeTone = 'success' | 'accent' | 'warning' | 'danger' | 'plain';

// An account whose token stopped working and must be re-authorized
export const needsReconnect = (account: ReconnectableAccount | null | undefined): boolean => account?.status === 'invalid' || account?.needsReauth === true;

// Share of a usage limit consumed, clamped to 0..100
export const getUsagePercent = (used: number | null | undefined, limit: number | null | undefined): number => {
  if (!limit || limit <= 0 || !used) return 0;
  return Math.min(100, Math.max(0, (used / limit) * 100));
};

const SUBSCRIPTION_TONES: Record<string, BadgeTone> = {
  active: 'success',
  trialing: 'accent',
  past_due: 'warning',
  incomplete: 'warning',
  unpaid: 'danger',
  incomplete_expired: 'danger',
};

// sc-badge tone for a Stripe subscription status
export const getSubscriptionTone = (status: string | null | undefined): BadgeTone => SUBSCRIPTION_TONES[(status || '').toLowerCase()] || 'plain';
