/**
 * Helpers for the referral history list. Referrers must never see the referred
 * person's full email or user ID, so everything returned here is masked.
 */

export type ReferralHistoryStatus = 'signed_up' | 'pending' | 'subscribed' | 'rewarded' | 'not_eligible';

/** Raw data gathered by the DAO for one referred person (server-side only). */
export interface ReferralHistoryRecord {
  status: string; // stored referral status, or 'signed_up' for a pending code on a user profile
  date: Date | null;
  rewardType?: string;
  rewardCredited?: boolean;
  displayName?: string;
  email?: string;
}

/** What the API returns for one referral. */
export interface ReferralHistoryItem {
  label: string | null;
  signedUpAt: string | null;
  status: ReferralHistoryStatus;
  rewardMonths: number | null;
}

const STATUS_MAP: Record<string, ReferralHistoryStatus> = {
  signed_up: 'signed_up',
  pending: 'pending',
  qualified: 'subscribed',
  rewarded: 'rewarded',
  rejected: 'not_eligible',
  revoked: 'not_eligible',
};

/**
 * "Jane Doe" -> "Jane D."; otherwise "jane@example.com" -> "j***@example.com".
 * Returns null when nothing safe to show exists.
 */
export function maskReferredUser(displayName?: string, email?: string): string | null {
  if (typeof displayName === 'string') {
    const parts = displayName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
    }
  }

  if (typeof email === 'string') {
    const match = email.trim().match(/^([^@\s]+)@([^@\s]+\.[^@\s]+)$/);
    if (match) {
      return `${match[1].charAt(0)}***@${match[2].toLowerCase()}`;
    }
  }

  return null;
}

export function toReferralHistoryItem(record: ReferralHistoryRecord): ReferralHistoryItem {
  const isRewarded = record.status === 'rewarded' && record.rewardCredited === true;
  return {
    label: maskReferredUser(record.displayName, record.email),
    signedUpAt: record.date ? record.date.toISOString() : null,
    status: STATUS_MAP[record.status] || 'pending',
    rewardMonths: isRewarded ? (record.rewardType === 'free_year' ? 12 : 1) : null,
  };
}
