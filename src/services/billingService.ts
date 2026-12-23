import { auth } from '../firebase';
import { applyImpersonationHeader, getApiBaseUrl, HeaderMap } from './api';

/** Stripe session links returned by checkout and portal. */
export interface BillingSessionResult {
  url?: string;
  [field: string]: unknown;
}

export interface BillingStatusResult {
  subscription?: Record<string, unknown> | null;
  [field: string]: unknown;
}

export type SaleConfig = Record<string, unknown>;

interface ApiErrorBody {
  message?: string;
}

class BillingService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  async createCheckoutSession(product: string, returnPath: string = '/app/upgrade'): Promise<BillingSessionResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/billing/create-checkout-session`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ product, returnPath })
    });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to create checkout session');
    }
    return res.json();
  }

  async createPortalSession(): Promise<BillingSessionResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/billing/portal`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to create portal session');
    }
    return res.json();
  }

  // Sends the impersonation session, so admins see the impersonated customer's plan
  async getStatus(): Promise<BillingStatusResult> {
    const headers = applyImpersonationHeader(await this.getAuthHeaders());
    const res = await fetch(`${getApiBaseUrl()}/billing/status`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch billing status');
    }
    return res.json();
  }

  // Public endpoint (no auth) so logged-out visitors on the landing page can see sales
  async getSaleConfig(): Promise<SaleConfig> {
    const res = await fetch(`${getApiBaseUrl()}/billing/sale-config`);
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch sale config');
    }
    return res.json();
  }
}

const billingService = new BillingService();
export default billingService;
