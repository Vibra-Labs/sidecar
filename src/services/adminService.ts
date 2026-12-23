import { auth } from '../firebase';
import { getApiBaseUrl, HeaderMap } from './api';

/** Loosely shaped admin data returned by the API. */
export type AdminResult = Record<string, unknown>;

export interface AIModelConfig {
  [field: string]: unknown;
}

interface ApiErrorBody {
  message?: string;
}

class AdminService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User not authenticated');
    }

    const token = await user.getIdToken();
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  async checkAdminStatus(): Promise<boolean> {
    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/token-analytics?timeframe=1d`, {
        method: 'GET',
        headers,
      });

      // If we get a 200 response, user is admin
      // If we get a 403, user is not admin
      return response.ok;
    } catch (error) {
      console.warn('Failed to check admin status:', error);
      return false;
    }
  }

  // Search for user by email
  async searchUserByEmail(email: string): Promise<AdminResult> {
    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/users?email=${encodeURIComponent(email)}`, {
        method: 'GET',
        headers,
      });

      if (!response.ok) {
        const error: ApiErrorBody = await response.json();
        throw new Error(error.message || 'Failed to search user');
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to search user:', error);
      throw error;
    }
  }

  // Create impersonation session
  async createImpersonationSession(targetUserId: string, reason: string): Promise<AdminResult> {
    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/impersonate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetUserId, reason }),
      });

      if (!response.ok) {
        const error: ApiErrorBody = await response.json();
        throw new Error(error.message || 'Failed to create impersonation session');
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to create impersonation session:', error);
      throw error;
    }
  }

  // End impersonation session
  async endImpersonationSession(sessionId: string): Promise<AdminResult> {
    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/impersonate/${sessionId}`, {
        method: 'DELETE',
        headers,
      });

      if (!response.ok) {
        const error: ApiErrorBody = await response.json();
        throw new Error(error.message || 'Failed to end impersonation session');
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to end impersonation session:', error);
      throw error;
    }
  }

  // Get active impersonation sessions
  async getActiveSessions(): Promise<AdminResult> {
    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/impersonate/active`, {
        method: 'GET',
        headers,
      });

      if (!response.ok) {
        const error: ApiErrorBody = await response.json();
        throw new Error(error.message || 'Failed to fetch active sessions');
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to fetch active sessions:', error);
      throw error;
    }
  }

  // AI model configuration
  async getAIModelConfig(): Promise<AIModelConfig> {
    const headers = await this.getAuthHeaders();
    const response = await fetch(`${getApiBaseUrl()}/admin/ai-model`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const errorBody: ApiErrorBody = await response.json().catch(() => ({}));
      const message = errorBody.message || `Failed to load AI model config (${response.status})`;
      throw new Error(message);
    }

    return response.json();
  }

  async updateAIModelConfig(config: AIModelConfig): Promise<AIModelConfig> {
    const headers = await this.getAuthHeaders();
    const response = await fetch(`${getApiBaseUrl()}/admin/ai-model`, {
      method: 'POST',
      headers,
      body: JSON.stringify(config),
    });

    if (!response.ok) {
      const error: ApiErrorBody = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Failed to update AI model config');
    }

    return response.json();
  }
}

const adminService = new AdminService();
export default adminService;
