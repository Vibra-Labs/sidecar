import { collection, query, orderBy, limit, doc, updateDoc, addDoc, serverTimestamp, getDocs, FieldValue } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { downloadCSV } from '../utils/csv';

// API Base URL (services use this WITHOUT adding /api - it's already included)
// IMPORTANT: Use /api as base - Firebase Hosting rewrites /api/* to the Cloud Function
// This avoids CORS issues by keeping frontend and API on the same domain
const getApiBase = (): string => {
  if (process.env.REACT_APP_USE_EMULATORS === 'true') {
    const projectId: string = process.env.REACT_APP_FIREBASE_PROJECT_ID || 'your-project-id';
    return `http://localhost:5001/${projectId}/us-central1/api`;
  }
  // Set this to use a deployed API while running the web app locally without emulators
  if (process.env.REACT_APP_API_URL) {
    return process.env.REACT_APP_API_URL;
  }
  // On production domains, use relative URL (Firebase Hosting rewrites handle it)
  return '/api';
};
const API_BASE: string = getApiBase();

export type HeaderMap = Record<string, string>;

/** A draft the AI wrote, before it is saved. */
export interface GeneratedPostInput {
  content?: string;
  reasoning?: string;
  confidence?: number | null;
  topics?: string[];
  embedding?: number[] | null;
}

/** A saved draft in users/{userId}/generatedPosts. */
export interface GeneratedPost {
  id: string;
  accountId?: string | null;
  content?: string;
  status?: string;
  [field: string]: unknown;
}

/** A draft being edited in bulk; `text` is the legacy field name. */
export interface GeneratedPostEdit {
  id?: string;
  content?: string;
  text?: string;
}

export interface EngagementCounts {
  likes?: number;
  replies?: number;
  reposts?: number;
  views?: number;
}

export interface BrandProfile {
  accountId?: string | null;
  brandSetId?: string | null;
  setupCompleted?: boolean;
  [field: string]: unknown;
}

export interface ApiErrorBody {
  error?: string;
  message?: string;
}

interface UpdateResult {
  id: string;
  success: boolean;
  error?: string;
}

// Export API base URL getter
export const getApiBaseUrl = (): string => API_BASE;

/** Absolute URL for a backend path. OAuth providers reject relative redirect URLs. */
export const getAbsoluteApiUrl = (path: string): string =>
  new URL(`${API_BASE}${path}`, window.location.origin).toString();

// Impersonation helpers ensure admin actions target the correct user context
const getImpersonationSessionId = (): string | null => {
  try {
    const impersonation = typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem('impersonation')
      : null;
    if (impersonation) {
      const parsed: { sessionId?: string } = JSON.parse(impersonation);
      return parsed.sessionId || null;
    }
  } catch (error) {
    console.error('Failed to read impersonation session from storage:', error);
  }
  return null;
};

export const applyImpersonationHeader = (headers: HeaderMap = {}): HeaderMap => {
  const sessionId = getImpersonationSessionId();
  if (sessionId) {
    return {
      ...headers,
      'x-impersonation-session': sessionId,
    };
  }
  return headers;
};

// Reads `error`/`message` from a JSON error body, falling back to `fallback`
const readErrorMessage = async (response: Response, fallback: string): Promise<string> => {
  try {
    const data: ApiErrorBody = await response.json();
    return data?.error || data?.message || fallback;
  } catch {
    return fallback;
  }
};

/**
 * Reads an error response's body once (a body can't be read twice) and
 * parses it when it is JSON. `json` is null for HTML or plain-text bodies.
 */
export const readErrorBody = async (response: Response): Promise<{ text: string; json: ApiErrorBody | null }> => {
  let text = '';
  try {
    text = await response.text();
  } catch (error) {
    console.error('Could not read error response:', error);
  }
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    // Not JSON; callers log the text
    return { text, json: null };
  }
};

const errorMessageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// API service for interacting with Firebase
export const apiService = {
  // Persist AI-generated posts so users can revisit unscheduled ideas
  async saveGeneratedPosts(
    posts: GeneratedPostInput[] = [],
    { userId, accountId }: { userId?: string; accountId?: string | null } = {}
  ): Promise<GeneratedPost[]> {
    if (!Array.isArray(posts) || posts.length === 0 || !userId) {
      return [];
    }

    const col = collection(db, 'users', userId, 'generatedPosts');

    const saved: GeneratedPost[] = [];
    for (const post of posts) {
      const payload: Record<string, unknown> & { generatedAt: FieldValue; createdAt: FieldValue } = {
        accountId: accountId || null,
        content: post.content || '',
        reasoning: post.reasoning || '',
        confidence: post.confidence || null,
        status: 'generated',
        generatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        source: 'ai',
        topics: post.topics || [],
        embedding: post.embedding || null,
      };

      try {
        const ref = await addDoc(col, payload);
        saved.push({ id: ref.id, ...payload, generatedAt: new Date(), createdAt: new Date() });
      } catch (error) {
        console.error('Error saving individual post:', error);
        throw error;
      }
    }
    return saved;
  },

  // Fetch saved generated posts for the current user
  async getUserGeneratedPosts(userId: string | undefined, max: number = 50): Promise<GeneratedPost[]> {
    if (!userId) {
      return [];
    }

    try {
      const col = collection(db, 'users', userId, 'generatedPosts');
      const snap = await getDocs(query(col, orderBy('generatedAt', 'desc'), limit(max)));
      const items: GeneratedPost[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      // Show only unscheduled ideas
      return items.filter((item) => (item.status || 'generated') === 'generated');
    } catch (e) {
      console.error('Failed to load user generated posts:', e);
      return [];
    }
  },

  // Generated posts can be reused across any account, so this returns all of the user's
  // unscheduled drafts. `accountId` is accepted for callers that pass it.
  async getAccountGeneratedPosts(userId: string | undefined, _accountId?: string | null, max: number = 50): Promise<GeneratedPost[]> {
    if (!userId) {
      return [];
    }

    try {
      const col = collection(db, 'users', userId, 'generatedPosts');
      const snap = await getDocs(query(col, orderBy('generatedAt', 'desc'), limit(max)));
      const items: GeneratedPost[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      // Filter to only show unscheduled posts
      return items.filter((item) => (item.status || 'generated') === 'generated');
    } catch (error) {
      console.error('Error loading generated posts:', error);
      return [];
    }
  },

  // Mark generated posts as scheduled so they disappear from the generated list
  async markGeneratedAsScheduled(docIds: string[] = [], userId?: string): Promise<void> {
    if (!userId) return;
    for (const id of docIds) {
      try {
        await updateDoc(doc(db, 'users', userId, 'generatedPosts', id), {
          status: 'scheduled',
          scheduledAt: serverTimestamp(),
        });
      } catch (e) {
        console.warn('Failed to mark generated as scheduled:', id, errorMessageOf(e));
      }
    }
  },

  // Local Firestore operations
  async updatePostLocal(
    postId: string,
    updates: Record<string, unknown>,
    userId: string,
    collectionName: string = 'generatedPosts'
  ): Promise<{ success: true }> {
    try {
      await updateDoc(doc(db, 'users', userId, collectionName, postId), updates);
      return { success: true };
    } catch (error) {
      console.error('Error updating post locally:', error);
      throw error;
    }
  },

  // Bulk update generated content
  async updateGeneratedContent(posts: GeneratedPostEdit[], userId: string): Promise<{ success: true; updated: number }> {
    try {
      if (!userId || !posts || posts.length === 0) {
        throw new Error('Missing required parameters for bulk update');
      }

      const updatePromises = posts.map(async (post): Promise<UpdateResult | null> => {
        if (!post.id) {
          console.warn('Skipping post without ID:', post);
          return null;
        }

        try {
          await updateDoc(doc(db, 'users', userId, 'generatedPosts', post.id), {
            content: post.content || post.text || '',
            updatedAt: serverTimestamp(),
          });
          return { id: post.id, success: true };
        } catch (error) {
          console.error(`Failed to update post ${post.id}:`, error);
          return { id: post.id, success: false, error: errorMessageOf(error) };
        }
      });

      const results = await Promise.all(updatePromises);
      const successful = results.filter((r): r is UpdateResult => Boolean(r && r.success));
      const failed = results.filter((r): r is UpdateResult => Boolean(r && !r.success));

      console.log(`Bulk update complete: ${successful.length} successful, ${failed.length} failed`);

      if (failed.length > 0) {
        throw new Error(`${failed.length} posts failed to update`);
      }

      return { success: true, updated: successful.length };
    } catch (error) {
      console.error('Error in bulk update:', error);
      throw error;
    }
  },

  async deleteGeneratedPost(postId: string, { userId }: { userId?: string } = {}): Promise<unknown> {
    // A post the server doesn't know about (404) is soft deleted locally instead
    const fallbackDelete = async (reason: Error): Promise<{ success: true; fallback: true }> => {
      if (!userId) throw reason;
      try {
        console.warn('Falling back to local delete for generated post:', postId, reason.message);
        await apiService.updatePostLocal(postId, { status: 'deleted' }, userId, 'generatedPosts');
        return { success: true, fallback: true };
      } catch (fallbackError) {
        console.error('Fallback delete failed for generated post:', postId, fallbackError);
        throw reason; // bubble original error
      }
    };

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`${API_BASE}/posts/generated/${postId}`, {
        method: 'DELETE',
        headers: applyImpersonationHeader({
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        }),
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type') || '';
        let errorDetail: ApiErrorBody | null = null;
        if (contentType.includes('application/json')) {
          try {
            errorDetail = await response.json();
          } catch (parseError) {
            console.warn('Failed to parse delete response as JSON:', parseError);
          }
        }
        const errorMessage = errorDetail?.message || `Failed to delete generated post (HTTP ${response.status})`;

        if (response.status === 404) {
          return await fallbackDelete(new Error(errorMessage));
        }

        throw new Error(errorMessage);
      }

      return await response.json();
    } catch (error) {
      // Only a 404 (post not on the server) falls back to a local soft delete, above.
      // Any other failure (403, 500, network) must reach the caller.
      console.error('Error deleting generated post:', error);
      throw error;
    }
  },

  // Export data to CSV
  exportToCSV(data: Record<string, unknown>[], filename: string): void {
    downloadCSV(data, filename);
  },

  // Weighted engagement: replies count double, reposts triple, boosted by engagement rate
  calculateEngagementScore(post: EngagementCounts): number {
    const likes = post.likes || 0;
    const replies = post.replies || 0;
    const reposts = post.reposts || 0;
    const views = post.views || 0;

    let score = likes + (replies * 2) + (reposts * 3);

    if (views > 0) {
      const engagementRate = (likes + replies + reposts) / views;
      score = score * (1 + engagementRate);
    }

    return Math.round(score * 100) / 100; // Round to 2 decimal places
  },

  // Brand Profile Management
  async saveBrandProfile(brandProfile: BrandProfile, brandSetId: string | null = null): Promise<unknown> {
    try {
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Not authenticated');
      }

      const token = await user.getIdToken();

      // Include brandSetId in the profile data (takes priority over accountId)
      const profileData: BrandProfile = {
        ...brandProfile,
        brandSetId: brandSetId || brandProfile.brandSetId || null,
        // Keep accountId for backward compatibility
        accountId: brandProfile.accountId || null,
      };

      const response = await fetch(`${API_BASE}/brand/profile`, {
        method: 'POST',
        headers: applyImpersonationHeader({
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        }),
        body: JSON.stringify(profileData),
      });

      if (!response.ok) {
        const message = await readErrorMessage(response, response.statusText || 'Unknown error');
        throw new Error(`HTTP ${response.status}: ${message}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error saving brand profile:', error);
      throw error;
    }
  },

  // Returns null when the user has no profile yet (404)
  async getBrandProfile(userId: string, brandSetIdOrAccountId: string | null = null): Promise<BrandProfile | null> {
    try {
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Not authenticated');
      }
      const token = await user.getIdToken();

      // The backend checks brandSetId first, then accountId (older profiles)
      const lookup = brandSetIdOrAccountId ? `brandSetId=${encodeURIComponent(brandSetIdOrAccountId)}&` : '';
      const url = `${API_BASE}/brand/profile/${userId}?${lookup}t=${Date.now()}`;

      const response = await fetch(url, {
        headers: applyImpersonationHeader({
          'Authorization': `Bearer ${token}`,
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
        }),
      });

      if (!response.ok) {
        if (response.status === 404) return null;
        const message = await readErrorMessage(response, response.statusText || 'Unknown error');
        throw new Error(`Failed to get brand profile: ${message}`);
      }

      const result: { data?: BrandProfile } & BrandProfile = await response.json();
      return result.data || result;
    } catch (error) {
      console.error('Error getting brand profile:', error);
      throw error;
    }
  },
};

export default apiService;
