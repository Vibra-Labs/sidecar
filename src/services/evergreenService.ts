/**
 * Evergreen Post Recycling Service
 *
 * API service for managing evergreen content library and recycling settings.
 */

import { auth } from '../firebase';
import { getApiBaseUrl, HeaderMap } from './api';

/** Loosely shaped evergreen data returned by the API. */
export type EvergreenResult = Record<string, unknown>;

export interface EvergreenListOptions {
  accountId?: string;
  status?: string;
  limit?: number;
  offset?: number;
}

interface ApiErrorBody {
  message?: string;
}

class EvergreenService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  /**
   * Get list of evergreen posts
   */
  async getEvergreenPosts(options: EvergreenListOptions = {}): Promise<EvergreenResult> {
    const { accountId, status, limit = 20, offset = 0 } = options;
    const headers = await this.getAuthHeaders();
    const params = new URLSearchParams();
    if (accountId) params.append('accountId', accountId);
    if (status) params.append('status', status);
    params.append('limit', limit.toString());
    params.append('offset', offset.toString());

    const res = await fetch(`${getApiBaseUrl()}/evergreen?${params}`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch evergreen posts');
    }
    return res.json();
  }

  /**
   * Mark a post as evergreen (add to library)
   */
  async createEvergreenPost(data: EvergreenResult): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to create evergreen post');
    }
    return res.json();
  }

  /**
   * Update evergreen post configuration
   */
  async updateEvergreenPost(id: string, updates: EvergreenResult): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to update evergreen post');
    }
    return res.json();
  }

  /**
   * Remove post from evergreen library
   */
  async deleteEvergreenPost(id: string): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/${id}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to delete evergreen post');
    }
    return res.json();
  }

  /**
   * Get AI-suggested posts to mark as evergreen
   */
  async getSuggestions(accountId: string, channelType?: string): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const params = new URLSearchParams({ accountId });
    if (channelType) params.append('channelType', channelType);

    const res = await fetch(`${getApiBaseUrl()}/evergreen/suggestions?${params}`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch suggestions');
    }
    return res.json();
  }

  /**
   * Manually trigger an immediate recycle
   */
  async recycleNow(id: string, options: EvergreenResult = {}): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/${id}/recycle-now`, {
      method: 'POST',
      headers,
      body: JSON.stringify(options),
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to schedule recycle');
    }
    return res.json();
  }

  /**
   * Preview AI-generated variations without scheduling
   */
  async previewVariations(id: string, options: EvergreenResult = {}): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/${id}/preview-variation`, {
      method: 'POST',
      headers,
      body: JSON.stringify(options),
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to generate variations');
    }
    return res.json();
  }

  /**
   * Get recycling statistics
   */
  async getStats(): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/stats/overview`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch statistics');
    }
    return res.json();
  }

  /**
   * Get user's recycling settings
   */
  async getSettings(): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/settings`, { headers });
    if (!res.ok) {
      const data: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Failed to fetch settings');
    }
    return res.json();
  }

  /**
   * Update user's recycling settings
   */
  async updateSettings(settings: EvergreenResult): Promise<EvergreenResult> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/evergreen/settings`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(settings),
    });
    if (!res.ok) {
      const err: ApiErrorBody = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to update settings');
    }
    return res.json();
  }
}

const evergreenService = new EvergreenService();
export default evergreenService;
