import { auth } from '../firebase';
import { getApiBaseUrl, applyImpersonationHeader, HeaderMap } from './api';

export interface BrandSet {
  id: string;
  name?: string;
  description?: string | null;
  color?: string;
  logoUrl?: string | null;
  [field: string]: unknown;
}

export interface BrandSetInput {
  name?: string;
  description?: string;
  color?: string;
  logoUrl?: string;
}

export interface BrandSetsResult {
  brandSets: BrandSet[];
  limits: { current: number; max: number; canCreate: boolean };
}

export interface BrandSetResult {
  success: boolean;
  brandSet: BrandSet;
}

interface ApiErrorBody {
  message?: string;
}

class BrandSetService {
  get baseUrl(): string {
    return getApiBaseUrl();
  }

  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return applyImpersonationHeader({ 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' });
  }

  /**
   * Get all brand sets for the current user
   */
  async getBrandSets(): Promise<BrandSetsResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch brand sets');
    }
    return res.json();
  }

  /**
   * Create a new brand set
   */
  async createBrandSet(data: BrandSetInput & { name: string }): Promise<BrandSetResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const responseData: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(responseData.message || 'Failed to create brand set');
    }
    return res.json();
  }

  /**
   * Update a brand set
   */
  async updateBrandSet(setId: string, data: BrandSetInput): Promise<BrandSetResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets/${setId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const responseData: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(responseData.message || 'Failed to update brand set');
    }
    return res.json();
  }

  /**
   * Delete a brand set
   */
  async deleteBrandSet(setId: string): Promise<{ success: boolean }> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets/${setId}`, {
      method: 'DELETE',
      headers
    });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to delete brand set');
    }
    return res.json();
  }

  /**
   * Assign an account to a brand set slot
   */
  async assignAccount(setId: string, accountId: string, channelType: string): Promise<BrandSetResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets/${setId}/assign/${accountId}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ channelType })
    });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to assign account');
    }
    return res.json();
  }

  /**
   * Remove an account from a brand set
   */
  async removeAccount(setId: string, accountId: string): Promise<BrandSetResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${this.baseUrl}/brand-sets/${setId}/accounts/${accountId}`, {
      method: 'DELETE',
      headers
    });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to remove account');
    }
    return res.json();
  }
}

export const brandSetService = new BrandSetService();
export default brandSetService;
