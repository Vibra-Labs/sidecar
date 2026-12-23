/**
 * Media Library Service
 *
 * Frontend service for managing the user's media library -
 * uploaded images and videos that can be browsed and reused.
 */

import { auth } from '../firebase';
import { ref, deleteObject } from 'firebase/storage';
import { storage } from '../firebase';
import { getApiBaseUrl, HeaderMap } from './api';

/** A media library item; the server owns the full shape. */
export interface MediaItem {
  id: string;
  [field: string]: unknown;
}

export interface MediaFolder {
  id: string;
  name?: string;
  color?: string | null;
  [field: string]: unknown;
}

export interface MediaLibraryOptions {
  limit?: number;
  startAfter?: string;
  folderId?: string | null;
  tags?: string[];
  contentType?: string;
  sortBy?: string;
  sortOrder?: string;
  isEvergreen?: boolean;
}

/** Fields sent when registering an uploaded file in the library. */
export interface RegisterMediaInput {
  url?: string;
  storagePath?: string;
  filename?: string;
  contentType?: string;
  size?: number;
  width?: number;
  height?: number;
  folderId?: string | null;
  tags?: string[];
}

interface ApiResult<T> {
  data?: T;
  hasMore?: boolean;
  duplicates?: string[];
  error?: string;
}

// Throws the server's `error` (or `fallback`) when the response failed
async function assertOk(res: Response, fallback: string): Promise<void> {
  if (!res.ok) {
    const data: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(data.error || fallback);
  }
}

class MediaLibraryService {
  async getAuthHeaders(): Promise<HeaderMap> {
    const user = auth.currentUser;
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  // ============================================
  // MEDIA ITEM METHODS
  // ============================================

  /**
   * Get media library items with pagination and filters
   */
  async getMediaLibrary(options: MediaLibraryOptions = {}): Promise<{ items: MediaItem[]; hasMore: boolean }> {
    const headers = await this.getAuthHeaders();
    const params = new URLSearchParams();

    if (options.limit) params.set('limit', String(options.limit));
    if (options.startAfter) params.set('startAfter', options.startAfter);
    // Only pass folderId if it has an actual value (not empty string or null)
    // When folderId is explicitly null, it means "root folder" (no folder)
    // When omitted, no folder filter is applied
    if (options.folderId) params.set('folderId', options.folderId);
    if (options.tags?.length) params.set('tags', options.tags.join(','));
    if (options.contentType) params.set('contentType', options.contentType);
    if (options.sortBy) params.set('sortBy', options.sortBy);
    if (options.sortOrder) params.set('sortOrder', options.sortOrder);
    if (options.isEvergreen !== undefined) params.set('isEvergreen', String(options.isEvergreen));

    const url = `${getApiBaseUrl()}/media${params.toString() ? '?' + params.toString() : ''}`;
    const res = await fetch(url, { headers });
    await assertOk(res, 'Failed to fetch media library');

    const result: ApiResult<MediaItem[]> = await res.json();
    return {
      items: result.data || [],
      hasMore: result.hasMore || false,
    };
  }

  /**
   * Register a media item in the library (called after upload)
   */
  async registerMedia(mediaData: RegisterMediaInput): Promise<string | undefined> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/media`, {
      method: 'POST',
      headers,
      body: JSON.stringify(mediaData),
    });
    await assertOk(res, 'Failed to register media');

    const result: ApiResult<{ id?: string }> = await res.json();
    return result.data?.id;
  }

  /**
   * Update media item metadata
   */
  async updateMediaItem(mediaId: string, updates: Record<string, unknown>): Promise<true> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/media/${mediaId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });
    await assertOk(res, 'Failed to update media item');
    return true;
  }

  /**
   * Delete a media item (also deletes from Firebase Storage)
   */
  async deleteMediaItem(mediaId: string, storagePath?: string | null): Promise<true> {
    // Delete from Firebase Storage first
    if (storagePath) {
      try {
        const storageRef = ref(storage, storagePath);
        await deleteObject(storageRef);
      } catch (err) {
        console.warn('Failed to delete file from storage:', err);
        // Continue with Firestore deletion even if storage fails
      }
    }

    // Delete from Firestore
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/media/${mediaId}`, {
      method: 'DELETE',
      headers,
    });
    await assertOk(res, 'Failed to delete media item');
    return true;
  }

  /**
   * Check if files with these filenames already exist in the library
   * Returns array of existing filenames
   */
  async checkDuplicates(filenames: string[] | null | undefined): Promise<string[]> {
    if (!filenames || filenames.length === 0) return [];

    const headers = await this.getAuthHeaders();
    const params = new URLSearchParams();
    params.set('filenames', filenames.join(','));

    const res = await fetch(`${getApiBaseUrl()}/media/check-duplicates?${params.toString()}`, { headers });

    if (!res.ok) {
      // If endpoint doesn't exist or fails, don't block upload
      console.warn('Duplicate check failed, allowing upload');
      return [];
    }

    const result: ApiResult<never> = await res.json();
    return result.duplicates || [];
  }

  // ============================================
  // FOLDER METHODS
  // ============================================

  /**
   * Get all folders for the user
   */
  async getFolders(): Promise<MediaFolder[]> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/media/folders/list`, { headers });
    await assertOk(res, 'Failed to fetch folders');

    const result: ApiResult<MediaFolder[]> = await res.json();
    return result.data || [];
  }

  /**
   * Create a new folder
   */
  async createFolder(name: string, color: string | null = null): Promise<string | undefined> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/media/folders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name, color }),
    });
    await assertOk(res, 'Failed to create folder');

    const result: ApiResult<{ id?: string }> = await res.json();
    return result.data?.id;
  }
}

const mediaLibraryService = new MediaLibraryService();
export default mediaLibraryService;
