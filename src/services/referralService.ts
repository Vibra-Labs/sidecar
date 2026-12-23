import { auth } from '../firebase';
import { getApiBaseUrl, HeaderMap } from './api';

/** Loosely shaped referral data returned by the API. */
export type ReferralResult = Record<string, unknown>;

/** One masked referral from the history endpoint. */
export interface ReferralHistoryItem {
  [field: string]: unknown;
}

interface ApiErrorBody {
  message?: string;
  error?: string;
}

interface ReferralHistoryResponse extends ApiErrorBody {
  success?: boolean;
  data?: unknown;
}

class ReferralService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  async getReferralCode(): Promise<ReferralResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/referral/code`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to get referral code');
    }
    return res.json();
  }

  async getReferralStats(): Promise<ReferralResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/referral/stats`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to get referral stats');
    }
    return res.json();
  }

  // Returns the user's latest referrals (masked), newest first
  async getReferralHistory(): Promise<ReferralHistoryItem[]> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/referral/history`, { headers });
    const data: ReferralHistoryResponse = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || data.message || 'Failed to get referral history');
    }
    return Array.isArray(data.data) ? data.data : [];
  }

  async applyCode(code: string): Promise<ReferralResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/referral/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
    });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to apply referral code');
    }
    return res.json();
  }
}

const referralService = new ReferralService();
export default referralService;
