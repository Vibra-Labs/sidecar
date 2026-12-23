import { auth } from '../firebase';
import { applyImpersonationHeader, getApiBaseUrl, HeaderMap } from './api';
import { getThemePresets } from '../utils/linkInBio';

/** JSON body returned by the link-in-bio API; shapes vary per route. */
export interface LinkInBioResponse {
  [field: string]: unknown;
}

export interface CreatePageInput {
  title?: string;
  slug?: string;
  bio?: string;
  avatarUrl?: string;
  theme?: unknown;
  socialLinks?: unknown;
}

export interface AddLinkInput {
  title?: string;
  url?: string;
  thumbnailUrl?: string;
  isActive?: boolean;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
}

// Returns the parsed body, or throws the server's `message` (or `fallback`)
async function readResponse(response: Response, fallback: string): Promise<LinkInBioResponse> {
  if (!response.ok) {
    const error: { message?: string } = await response.json();
    throw new Error(error.message || fallback);
  }
  return response.json();
}

/**
 * Link in Bio Service
 * Manages Link in Bio pages, links, and analytics
 */
class LinkInBioService {
  async getHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    const token = await user.getIdToken();
    return applyImpersonationHeader({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
  }

  // ==================== PAGE MANAGEMENT ====================

  /**
   * Get all Link in Bio pages for the current user
   */
  async getPages(): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages`, { headers });
    return readResponse(response, 'Failed to fetch pages');
  }

  /**
   * Create a new Link in Bio page
   */
  async createPage({ title, slug, bio, avatarUrl, theme, socialLinks }: CreatePageInput): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title, slug, bio, avatarUrl, theme, socialLinks }),
    });
    return readResponse(response, 'Failed to create page');
  }

  /**
   * Update a page
   */
  async updatePage(pageId: string, updates: Record<string, unknown>): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });
    return readResponse(response, 'Failed to update page');
  }

  /**
   * Delete a page
   */
  async deletePage(pageId: string): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}`, {
      method: 'DELETE',
      headers,
    });
    return readResponse(response, 'Failed to delete page');
  }

  /**
   * Publish or unpublish a page
   */
  async togglePublish(pageId: string, isPublished: boolean): Promise<LinkInBioResponse> {
    return this.updatePage(pageId, { isPublished });
  }

  // ==================== LINK MANAGEMENT ====================

  /**
   * Add a new link to a page
   */
  async addLink(
    pageId: string,
    { title, url, thumbnailUrl, isActive = true, scheduledStart, scheduledEnd }: AddLinkInput
  ): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title, url, thumbnailUrl, isActive, scheduledStart, scheduledEnd }),
    });
    return readResponse(response, 'Failed to add link');
  }

  /**
   * Update a link
   */
  async updateLink(pageId: string, linkId: string, updates: Record<string, unknown>): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}/links/${linkId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });
    return readResponse(response, 'Failed to update link');
  }

  /**
   * Delete a link
   */
  async deleteLink(pageId: string, linkId: string): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}/links/${linkId}`, {
      method: 'DELETE',
      headers,
    });
    return readResponse(response, 'Failed to delete link');
  }

  /**
   * Reorder links
   */
  async reorderLinks(pageId: string, linkIds: string[]): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/pages/${pageId}/reorder`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linkIds }),
    });
    return readResponse(response, 'Failed to reorder links');
  }

  // ==================== ANALYTICS ====================

  /**
   * Get analytics for a page
   */
  async getAnalytics(pageId: string, days: number = 30): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(
      `${getApiBaseUrl()}/link-in-bio/pages/${pageId}/analytics?days=${days}`,
      { headers }
    );
    return readResponse(response, 'Failed to fetch analytics');
  }

  // ==================== SLUG UTILITIES ====================

  /**
   * Check if a slug is available
   */
  async checkSlugAvailability(slug: string): Promise<LinkInBioResponse> {
    const headers = await this.getHeaders();
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/check-slug/${encodeURIComponent(slug)}`, {
      headers,
    });
    return readResponse(response, 'Failed to check slug');
  }

  /**
   * Generate a slug from text
   */
  generateSlug(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  // ==================== PUBLIC PAGE ACCESS ====================

  /**
   * Get public page data (no auth required)
   */
  async getPublicPage(slug: string): Promise<LinkInBioResponse> {
    const response = await fetch(`${getApiBaseUrl()}/link-in-bio/public/${encodeURIComponent(slug)}`);
    return readResponse(response, 'Page not found');
  }

  /**
   * Track a link click (no auth required)
   */
  async trackClick(slug: string, linkId: string): Promise<void> {
    try {
      await fetch(`${getApiBaseUrl()}/link-in-bio/public/${encodeURIComponent(slug)}/click/${encodeURIComponent(linkId)}`, {
        method: 'POST',
      });
    } catch (error) {
      // Silently fail - click tracking is best-effort
      console.warn('Failed to track click:', error);
    }
  }

  // ==================== THEME PRESETS ====================

  getThemePresets(): ReturnType<typeof getThemePresets> {
    return getThemePresets();
  }

  /**
   * Get the public URL for a Link in Bio page
   */
  getPublicUrl(slug: string): string {
    const baseUrl = process.env.REACT_APP_PUBLIC_URL || window.location.origin;
    return `${baseUrl}/link/${slug}`;
  }
}

const linkInBioService = new LinkInBioService();
export default linkInBioService;
