import { Firestore, FieldValue, Timestamp, DocumentReference } from 'firebase-admin/firestore';
import { EncryptedData, encrypt, readCredential } from '../utils/crypto';
import logger from '../utils/logger';
import { OAuthState } from '../utils/oauth';
import { PlanLimitError } from '../utils/errors';
import { ThreadsUser, PostWithMetrics } from '../clients/threadsClient';
import { isPremiumProfile } from '../services/entitlements';
import { LIMITS } from '../config/limits';
import { ReferralHistoryRecord } from '../utils/referralHistory';
import { currentBillingPeriod } from '../utils/billingPeriod';

export interface ThreadsAccount {
  userId: string;
  threadsUserId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  status: 'active' | 'invalid' | 'disconnected';
  needsReauth?: boolean;
  statusReason?: string | null;
  tokenExpiresAt: Date;
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ThreadsToken {
  userId: string;
  accountId: string;
  encAccessToken: EncryptedData;
  permissions: string[];
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ThreadsPostDoc {
  userId: string;
  accountId: string;
  threadsPostId: string;
  url: string;
  publishedAt: Date;
  text?: string;
  media: {
    type?: string;
    url?: string;
    thumbnailUrl?: string;
  }[];
  metrics: {
    views?: number;
    likes?: number;
    replies?: number;
    reposts?: number;
    quotes?: number;
  };
  postType: 'user_post' | 'scheduled_post' | 'generated_post';
  creationMethod: 'threads_sync' | 'manual_entry' | 'ai_generated' | 'scheduled';
  ingestedAt: Date;
  updatedAt: Date;
}

// Helper type for Firestore timestamps that can be either Timestamp or Date
export type FirestoreTimestamp = Timestamp | Date;

// Helper to convert FirestoreTimestamp to Date
export function toDate(timestamp: FirestoreTimestamp | undefined): Date | undefined {
  if (!timestamp) return undefined;
  if (timestamp instanceof Date) return timestamp;
  return timestamp.toDate();
}

export interface UserProfile {
  userId: string;
  primaryAccountId?: string;
  defaultAccountId?: string;
  email?: string;
  isAdmin?: boolean;
  stripeCustomerId?: string;
  subscription?: {
    status: string;
    plan: string;
    introUsed?: boolean;
    currentPeriodEnd?: FirestoreTimestamp;
    currentPeriodStart?: FirestoreTimestamp;
    // Brand set limits
    maxBrandSets?: number;   // 0 for free, 1+ for pro (base + add-ons)
    addOnSets?: number;      // Number of additional sets purchased beyond base
  };
  createdAt?: Date;
  updatedAt?: Date;
  // Allow additional properties for extensibility
  [key: string]: unknown;
}

export interface BrandProfile {
  userId: string;
  brandName: string;
  description?: string;
  website?: string;
  industry?: string;
  customIndustry?: string;
  tone: 'professional' | 'casual' | 'friendly' | 'authoritative' | 'playful' | 'custom';
  customTone?: string;
  writingStyle: 'formal' | 'conversational' | 'educational' | 'entertaining' | 'inspirational';
  targetAudience: string;
  contentPillars: string[]; // Array of main content themes
  topicsToFocus: string[];
  topicsToAvoid: string[];
  callToActionStyle: 'direct' | 'subtle' | 'question-based' | 'none';
  hashtagStrategy: 'none' | 'minimal' | 'moderate' | 'extensive';
  postFrequency: 'daily' | 'few-times-week' | 'weekly' | 'custom';
  setupCompleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Engagement prediction interface for post analytics
export interface EngagementPrediction {
  predictedLikes?: { expected: number; range?: { min: number; max: number } };
  predictedReplies?: { expected: number; range?: { min: number; max: number } };
  predictedReposts?: { expected: number; range?: { min: number; max: number } };
  confidence?: number;
  factors?: string[];
}

// Brand set channel types - shared constant for consistency
export const BRAND_SET_CHANNELS = ['threads', 'bluesky', 'instagram', 'facebook', 'mastodon', 'twitter', 'linkedin'] as const;
export type BrandSetChannelType = typeof BRAND_SET_CHANNELS[number];

// Maps channel types to their Firestore collection names
export const CHANNEL_COLLECTION_MAP: Record<BrandSetChannelType, string> = {
  threads: 'threadsAccounts',
  bluesky: 'blueskyAccounts',
  instagram: 'instagramAccounts',
  facebook: 'facebookPages',
  mastodon: 'mastodonAccounts',
  twitter: 'channelAccounts',
  linkedin: 'channelAccounts',
};

export interface BrandSetSlots {
  threads: string | null;
  bluesky: string | null;
  instagram: string | null;
  facebook: string | null;
  mastodon: string | null;
  twitter: string | null;
  linkedin: string | null;
}

export interface BrandSet {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  color: string;
  logoUrl: string | null;
  slots: BrandSetSlots;
  createdAt: Date;
  updatedAt: Date;
}

export interface BrandSetLimits {
  allowed: boolean;
  reason?: string;
  current: number;
  max: number;
}

/** Writes per sync batch; Firestore caps a batch at 500. */
const SYNC_BATCH_SIZE = 400;

interface SyncedPostWrite {
  ref: DocumentReference;
  data: Record<string, unknown>;
  isUpdate: boolean;
}

export class FirestoreDAO {
  constructor(private _db: Firestore) { }

  get db(): Firestore {
    return this._db;
  }

  // OAuth State Management - stores as user subcollection by platform
  async saveOAuthState(state: OAuthState, platform: string = 'threads'): Promise<void> {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes TTL
    try {
      await this._db
        .collection('users')
        .doc(state.uid)
        .collection('oauthStates')
        .doc(platform)
        .collection('states')
        .doc(state.state)
        .set({
          ...state,
          platform,
          createdAt: FieldValue.serverTimestamp(),
          expiresAt,
        });
    } catch (error) {
      logger.error('Error saving OAuth state:', error);
      throw error;
    }
  }

  async getOAuthState(state: string, platform: string = 'threads'): Promise<OAuthState | null> {
    try {
      logger.info(`Getting OAuth state: ${state} for platform: ${platform}`);

      // Use collectionGroup to query across all users' oauth states for this platform
      const snapshot = await this._db
        .collectionGroup('states')
        .where('state', '==', state)
        .where('platform', '==', platform)
        .limit(1)
        .get();

      if (snapshot.empty) {
        logger.info('OAuth state not found in new structure');
        return null;
      }

      const doc = snapshot.docs[0];
      const data = doc.data();
      logger.info('Found OAuth state in new structure');

      return {
        ...data,
        createdAt: data.createdAt.toDate(),
      } as OAuthState;
    } catch (error) {
      logger.error('Error getting OAuth state (may need Firestore index):', error);
      return null;
    }
  }

  async deleteOAuthState(state: string, platform: string = 'threads'): Promise<void> {
    try {
      // Find and delete the state using collectionGroup
      const snapshot = await this._db
        .collectionGroup('states')
        .where('state', '==', state)
        .where('platform', '==', platform)
        .limit(1)
        .get();

      if (!snapshot.empty) {
        await snapshot.docs[0].ref.delete();
      }
    } catch (error) {
      logger.error('Error deleting OAuth state:', error);
    }
  }

  // Cleanup helper: remove old states for a user
  async purgeOAuthStatesForUser(uid: string, olderThanMs: number = 60 * 60 * 1000): Promise<number> {
    // Skip cleanup for now to avoid index issues - states expire anyway
    logger.info('OAuth state cleanup skipped to avoid index requirements');
    return 0;
  }

  // Threads Accounts
  async upsertThreadsAccount(
    userId: string,
    user: ThreadsUser,
    tokenExpiresAt: Date,
    options: { isPrimary?: boolean } = {}
  ): Promise<string> {
    const accountId = `${userId}_${user.threadsUserId}`;

    // Check if this will be the first account (make it primary by default)
    const existingAccounts = await this.getUserThreadsAccounts(userId);
    const isFirstAccount = existingAccounts.length === 0;
    const isPrimary = options.isPrimary !== undefined ? options.isPrimary : isFirstAccount;

    const accountData: Partial<ThreadsAccount> = {
      userId,
      threadsUserId: user.threadsUserId,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      status: 'active',
      tokenExpiresAt,
      isPrimary,
      connectedAt: new Date(),
      lastSyncedAt: new Date(),
      updatedAt: new Date(),
    };

    // Store under user subcollection: users/{userId}/threadsAccounts/{accountId}
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .doc(accountId);
    const doc = await docRef.get();

    if (doc.exists) {
      // Reconnecting clears the "needs reauth" flags set by the token refresher
      await docRef.update({
        ...accountData,
        needsReauth: false,
        statusReason: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        ...accountData,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // If setting as primary, update user's primary account ID and unset others
    if (isPrimary) {
      await this.setPrimaryThreadsAccount(userId, accountId);
    }

    return accountId;
  }

  async getThreadsAccount(accountId: string): Promise<ThreadsAccount | null> {
    // accountId format: {userId}_{threadsUserId}. Use last underscore to be safe.
    const sep = accountId.lastIndexOf('_');
    const userId = sep > 0 ? accountId.slice(0, sep) : accountId;
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .doc(accountId)
      .get();
    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      ...data,
      tokenExpiresAt: data.tokenExpiresAt.toDate(),
      connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
      lastSyncedAt: data.lastSyncedAt?.toDate(),
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      isPrimary: data.isPrimary || false,
    } as ThreadsAccount;
  }

  async getUserThreadsAccounts(userId: string): Promise<ThreadsAccount[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .get();

    const accounts = snapshot.docs.map(doc => {
      const data = doc.data();
      const tokenExpiresAt = data.tokenExpiresAt?.toDate ? data.tokenExpiresAt.toDate() : new Date();
      const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(0);
      const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate() : createdAt;
      const connectedAt = data.connectedAt?.toDate ? data.connectedAt.toDate() : createdAt;
      const lastSyncedAt = data.lastSyncedAt?.toDate ? data.lastSyncedAt.toDate() : undefined;
      return {
        ...data,
        tokenExpiresAt,
        connectedAt,
        lastSyncedAt,
        createdAt,
        updatedAt,
        isPrimary: data.isPrimary || false,
      } as ThreadsAccount;
    });

    return accounts.sort((a, b) => {
      if (a.isPrimary === b.isPrimary) {
        return (b.connectedAt?.getTime?.() || 0) - (a.connectedAt?.getTime?.() || 0);
      }
      return a.isPrimary ? -1 : 1;
    });
  }

  // New multi-account management methods
  async listThreadsAccounts(userId: string): Promise<ThreadsAccount[]> {
    return this.getUserThreadsAccounts(userId);
  }

  async addThreadsAccount(
    userId: string,
    user: ThreadsUser,
    tokenExpiresAt: Date,
    options: { isPrimary?: boolean } = {}
  ): Promise<string> {
    // Single source of truth for plan limits: active accounts only (Free 1 / Pro 3 / admin 10)
    const existingAccounts = await this.getUserThreadsAccounts(userId);

    // Reconnecting an account the user already has never counts against the limit
    const isReconnect = existingAccounts.some(account => account.threadsUserId === user.threadsUserId);

    if (!isReconnect) {
      const { current, limit, canAddMore } = await this.getChannelAccountLimits(userId, 'threads');
      if (!canAddMore) {
        logger.info(`Threads account limit reached for user: ${userId}, active: ${current}, limit: ${limit}`);
        throw new PlanLimitError(limit === 1
          ? 'Free users are limited to 1 Threads account. Upgrade to Premium to connect more, or remove an account first.'
          : `Your plan is limited to ${limit} Threads accounts per channel. Remove an account to connect a different one.`);
      }
    }

    const accountId = await this.upsertThreadsAccount(userId, user, tokenExpiresAt, options);

    // Log account connection event
    logger.info(`Account connected: ${accountId} for user ${userId}, handle: @${user.handle}, isPrimary: ${options.isPrimary || false}`);

    return accountId;
  }

  async setPrimaryThreadsAccount(userId: string, accountId: string): Promise<void> {
    const batch = this._db.batch();

    // First, unset isPrimary for all existing accounts
    const accounts = await this.getUserThreadsAccounts(userId);
    const previousPrimary = accounts.find(account => account.isPrimary);

    for (const account of accounts) {
      if (account.isPrimary) {
        const docRef = this._db
          .collection('users')
          .doc(userId)
          .collection('threadsAccounts')
          .doc(`${userId}_${account.threadsUserId}`);
        batch.update(docRef, { isPrimary: false });
      }
    }

    // Set the new primary account
    const newPrimaryRef = this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .doc(accountId);
    batch.update(newPrimaryRef, { isPrimary: true });

    // Update user's primary account reference
    const userRef = this._db.collection('users').doc(userId);
    batch.set(userRef, {
      primaryAccountId: accountId,
      defaultAccountId: accountId,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    await batch.commit();

    // Log primary account change
    const newPrimary = accounts.find(account => `${userId}_${account.threadsUserId}` === accountId);
    logger.info(`Primary account changed for user ${userId}: ${previousPrimary?.handle || 'none'} -> ${newPrimary?.handle || 'unknown'} (${accountId})`);
  }

  async removeThreadsAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getThreadsAccount(accountId);
    if (!account || account.userId !== userId) {
      throw new Error('Account not found or access denied');
    }

    const batch = this._db.batch();
    const wasPrimary = account.isPrimary;

    // Delete the account
    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .doc(accountId);
    batch.update(accountRef, { status: 'disconnected' });

    // Clear associated tokens
    const tokenRef = this._db
      .collection('users')
      .doc(userId)
      .collection('threadsTokens')
      .doc(accountId);
    batch.delete(tokenRef);

    // If this was the primary account, set another as primary
    if (account.isPrimary) {
      const remainingAccounts = (await this.getUserThreadsAccounts(userId))
        .filter(a => a.status === 'active' && `${userId}_${a.threadsUserId}` !== accountId);

      if (remainingAccounts.length > 0) {
        const newPrimaryRef = this._db
          .collection('users')
          .doc(userId)
          .collection('threadsAccounts')
          .doc(`${userId}_${remainingAccounts[0].threadsUserId}`);
        batch.update(newPrimaryRef, { isPrimary: true });

        const userRef = this._db.collection('users').doc(userId);
        batch.set(userRef, {
          primaryAccountId: `${userId}_${remainingAccounts[0].threadsUserId}`,
          defaultAccountId: `${userId}_${remainingAccounts[0].threadsUserId}`,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        logger.info(`Account removed, new primary set for user ${userId}: @${remainingAccounts[0].handle}`);
      } else {
        // No accounts left, clear primary reference
        const userRef = this._db.collection('users').doc(userId);
        batch.set(userRef, {
          primaryAccountId: null,
          defaultAccountId: null,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        logger.info(`Last account removed for user ${userId}, no primary account remaining`);
      }
    }

    await batch.commit();

    // Log account removal
    logger.info(`Account removed: ${accountId} (@${account.handle}) for user ${userId}, was primary: ${wasPrimary}`);
  }

  async getPrimaryThreadsAccount(userId: string): Promise<ThreadsAccount | null> {
    const accounts = await this.getUserThreadsAccounts(userId);
    return accounts.find(account => account.isPrimary && account.status === 'active') || null;
  }

  async updateAccountSyncTime(userId: string, accountId: string): Promise<void> {
    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection('threadsAccounts')
      .doc(accountId);

    await accountRef.update({
      lastSyncedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  }

  async updateAccountFollowerCount(accountId: string, followersCount: number): Promise<void> {
    // Get the account to find the userId
    const account = await this.getThreadsAccount(accountId);
    if (!account) {
      throw new Error(`Account ${accountId} not found`);
    }

    const accountRef = this._db
      .collection('users')
      .doc(account.userId)
      .collection('threadsAccounts')
      .doc(accountId);

    await accountRef.update({
      followersCount,
      updatedAt: FieldValue.serverTimestamp()
    });
  }

  // Threads Tokens (stored in user subcollections)
  async saveThreadsToken(
    userId: string,
    accountId: string,
    accessToken: string,
    permissions: string[],
    expiresAt: Date
  ): Promise<string> {
    // Store token in user's subcollection: users/{userId}/threadsTokens/{accountId}
    const tokenData = {
      accountId,
      encAccessToken: encrypt(accessToken),
      permissions,
      expiresAt,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await this._db
      .collection('users')
      .doc(userId)
      .collection('threadsTokens')
      .doc(accountId)
      .set(tokenData);

    return accountId;
  }

  async getValidTokenForAccount(userId: string, accountId: string): Promise<string | null> {
    const now = new Date();

    try {
      const tokenDoc = await this._db
        .collection('users')
        .doc(userId)
        .collection('threadsTokens')
        .doc(accountId)
        .get();

      if (!tokenDoc.exists) return null;

      const data = tokenDoc.data();
      if (!data || data.expiresAt.toDate() <= now) return null;

      return readCredential(data.encAccessToken ?? data.accessToken) || null;
    } catch (error) {
      logger.error('Error getting token:', error);
      return null;
    }
  }

  async getTokenForRefresh(userId: string, accountId: string): Promise<{ tokenId: string; accessToken: string } | null> {
    try {
      const tokenDoc = await this._db
        .collection('users')
        .doc(userId)
        .collection('threadsTokens')
        .doc(accountId)
        .get();

      if (!tokenDoc.exists) return null;

      const data = tokenDoc.data();
      if (!data) return null;

      const accessToken = readCredential(data.encAccessToken ?? data.accessToken);
      if (!accessToken) return null;

      return { tokenId: accountId, accessToken };
    } catch (error) {
      logger.error('Error getting token for refresh:', error);
      return null;
    }
  }

  async updateTokenAfterRefresh(
    userId: string,
    accountId: string,
    newAccessToken: string,
    newExpiresAt: Date
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('threadsTokens')
      .doc(accountId)
      .update({
        encAccessToken: encrypt(newAccessToken),
        accessToken: FieldValue.delete(), // Drop any older plain text copy
        expiresAt: newExpiresAt,
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async clearAllTokensForAccount(userId: string, accountId: string): Promise<void> {
    try {
      await this._db
        .collection('users')
        .doc(userId)
        .collection('threadsTokens')
        .doc(accountId)
        .delete();
    } catch (error) {
      logger.warn('Token not found to delete:', error);
    }
  }

  // ============================================
  // POST ARCHIVE HELPERS
  // Syncs only add/update posts - they never delete older ones - and reads
  // page backwards with a `before` cursor so the full archive stays reachable.
  // ============================================

  /**
   * Build the update payload for a post that already exists in Firestore.
   * Preserves history: never overwrites the original ingestedAt/postType/creationMethod,
   * and never replaces real metrics or text with empty values (e.g. when the
   * platform's insights API fails and the client falls back to zeros).
   */
  private buildSyncedPostUpdate(
    existing: Record<string, any>,
    postData: Record<string, any>,
    textField: 'text' | 'content'
  ): Record<string, any> {
    const { ingestedAt, postType, creationMethod, ...update } = postData;

    const incomingMetrics: Record<string, unknown> = update.metrics || {};
    const mergedMetrics: Record<string, unknown> = { ...(existing.metrics || {}) };
    for (const [key, value] of Object.entries(incomingMetrics)) {
      const stored: unknown = mergedMetrics[key];
      // Engagement counts never meaningfully decrease, so max() per field drops fallback zeros
      if (typeof value === 'number' && typeof stored === 'number') {
        mergedMetrics[key] = Math.max(stored, value);
      } else if (value !== undefined && value !== null) {
        mergedMetrics[key] = value;
      }
    }
    update.metrics = mergedMetrics;

    if (!update[textField] && existing[textField]) {
      delete update[textField];
    }

    return { ...update, updatedAt: FieldValue.serverTimestamp() };
  }

  /**
   * Build the batch write for one synced post: update (merging history) if it exists, else create.
   */
  private async buildSyncedPostWrite(
    docRef: DocumentReference,
    postData: Record<string, any>,
    textField: 'text' | 'content'
  ): Promise<SyncedPostWrite> {
    const doc = await docRef.get();
    if (doc.exists) {
      // Never clobber archived history (metrics/text/ingestedAt) with empty sync data
      return { ref: docRef, data: this.buildSyncedPostUpdate(doc.data() || {}, postData, textField), isUpdate: true };
    }
    return {
      ref: docRef,
      data: { ...postData, ingestedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() },
      isUpdate: false,
    };
  }

  /**
   * Commit sync writes in chunks, since Firestore rejects batches over 500 writes.
   */
  private async commitSyncedPostWrites(writes: SyncedPostWrite[]): Promise<void> {
    for (let start = 0; start < writes.length; start += SYNC_BATCH_SIZE) {
      const batch = this._db.batch();
      for (const write of writes.slice(start, start + SYNC_BATCH_SIZE)) {
        if (write.isUpdate) {
          batch.update(write.ref, write.data);
        } else {
          batch.set(write.ref, write.data);
        }
      }
      await batch.commit();
    }
  }

  /**
   * Query one page of synced posts for an account, newest first.
   * `before` returns posts strictly older than the given date (archive paging).
   * Uses the existing (accountId ASC, publishedAt DESC) collection-group indexes.
   */
  private async queryAccountPostsPage(
    collectionName: string,
    accountId: string,
    limit: number,
    options: { after?: Date; before?: Date } = {}
  ): Promise<any[]> {
    let query = this._db
      .collectionGroup(collectionName)
      .where('accountId', '==', accountId);

    if (options.after) {
      query = query.where('publishedAt', '>', options.after);
    }
    if (options.before) {
      query = query.where('publishedAt', '<', options.before);
    }

    const snapshot = await query
      .orderBy('publishedAt', 'desc')
      .limit(limit)
      .get();

    const toDate = (value: any): Date | undefined =>
      value && typeof value.toDate === 'function' ? value.toDate() : value;

    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        ...data,
        publishedAt: toDate(data.publishedAt),
        ingestedAt: toDate(data.ingestedAt),
        updatedAt: toDate(data.updatedAt),
      };
    });
  }

  // Threads Posts
  async upsertThreadsPosts(
    userId: string,
    accountId: string,
    posts: PostWithMetrics[]
  ): Promise<number> {
    const writes: SyncedPostWrite[] = [];
    let upsertCount = 0;

    for (const post of posts) {
      const postId = `${accountId}_${post.id}`;
      // Store posts under user subcollection for better security isolation
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('threadsPosts')
        .doc(postId);

      // Filter out undefined values from media
      const mediaData: any = {
        type: post.mediaType || 'TEXT',
      };
      if (post.mediaUrl) mediaData.url = post.mediaUrl;
      if (post.thumbnailUrl) mediaData.thumbnailUrl = post.thumbnailUrl;

      const postData: Partial<ThreadsPostDoc> = {
        userId,
        accountId,
        threadsPostId: post.id,
        url: post.permalink,
        publishedAt: new Date(post.timestamp),
        text: post.text || '',
        media: [mediaData],
        metrics: post.metrics || {},
        postType: 'user_post', // Type: 'user_post', 'scheduled_post', 'generated_post'
        creationMethod: 'threads_sync', // Method: 'threads_sync', 'manual_entry', 'ai_generated', 'scheduled'
        ingestedAt: new Date(),
        updatedAt: new Date(),
      };

      writes.push(await this.buildSyncedPostWrite(docRef, postData, 'text'));

      upsertCount++;
    }

    await this.commitSyncedPostWrites(writes);
    return upsertCount;
  }

  // Save scheduled post with tracking
  async saveScheduledPost(userId: string, accountId: string, postData: {
    text: string;
    scheduledFor: Date;
    status: 'scheduled' | 'published' | 'failed';
    generatedByAI?: boolean;
    topics?: string[];
    embedding?: number[];
  }): Promise<string> {
    const postRef = this._db.collection('users').doc(userId).collection('scheduledPosts').doc();

    const scheduledPostData = {
      ...postData,
      postType: 'scheduled_post' as const,
      creationMethod: postData.generatedByAI ? 'ai_generated' as const : 'manual_entry' as const,
      accountId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await postRef.set(scheduledPostData);
    return postRef.id;
  }

  // Save generated post with tracking
  async saveGeneratedPost(userId: string, accountId: string, postData: {
    text: string;
    prompt?: string;
    analysisId?: string;
    status: 'generated' | 'scheduled' | 'published';
    topics?: string[];
    embedding?: number[];
  }): Promise<string> {
    const postRef = this._db.collection('users').doc(userId).collection('generatedPosts').doc();

    const generatedPostData = {
      ...postData,
      postType: 'generated_post' as const,
      creationMethod: 'ai_generated' as const,
      accountId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await postRef.set(generatedPostData);
    return postRef.id;
  }

  // Get analytics data by post type and creation method
  async getPostAnalytics(userId: string, timeRange?: { start: Date; end: Date }) {
    let query = this._db.collection('users').doc(userId).collection('threadsPosts');

    if (timeRange) {
      query = query.where('publishedAt', '>=', timeRange.start)
        .where('publishedAt', '<=', timeRange.end) as any;
    }

    const snapshot = await query.get();
    const posts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    const analytics = {
      totalPosts: posts.length,
      byType: {
        user_posts: posts.filter(p => (p as any).postType === 'user_post').length,
        scheduled_posts: posts.filter(p => (p as any).postType === 'scheduled_post').length,
        generated_posts: posts.filter(p => (p as any).postType === 'generated_post').length,
      },
      byMethod: {
        threads_sync: posts.filter(p => (p as any).creationMethod === 'threads_sync').length,
        manual_entry: posts.filter(p => (p as any).creationMethod === 'manual_entry').length,
        ai_generated: posts.filter(p => (p as any).creationMethod === 'ai_generated').length,
        scheduled: posts.filter(p => (p as any).creationMethod === 'scheduled').length,
      },
      engagement: {
        total_likes: posts.reduce((sum, p) => sum + ((p as any).metrics?.likes || 0), 0),
        total_replies: posts.reduce((sum, p) => sum + ((p as any).metrics?.replies || 0), 0),
        total_reposts: posts.reduce((sum, p) => sum + ((p as any).metrics?.reposts || 0), 0),
        avg_engagement: posts.length > 0 ?
          posts.reduce((sum, p) => sum + (((p as any).metrics?.likes || 0) + ((p as any).metrics?.replies || 0) + ((p as any).metrics?.reposts || 0)), 0) / posts.length : 0
      }
    };

    return analytics;
  }

  async getThreadsPosts(
    accountId: string,
    limit: number = 50,
    after?: string,
    before?: Date
  ): Promise<ThreadsPostDoc[]> {
    // Query across all users via collection group
    const afterDate: Date | undefined = after ? new Date(after) : undefined;
    const posts = await this.queryAccountPostsPage('threadsPosts', accountId, limit, {
      after: afterDate && !Number.isNaN(afterDate.getTime()) ? afterDate : undefined,
      before,
    });
    return posts as ThreadsPostDoc[];
  }

  async getLatestPostDate(accountId: string): Promise<Date | null> {
    const snapshot = await this._db
      .collectionGroup('threadsPosts')
      .where('accountId', '==', accountId)
      .orderBy('publishedAt', 'desc')
      .limit(1)
      .get();

    if (snapshot.empty) return null;

    const data = snapshot.docs[0].data();
    return data.publishedAt.toDate();
  }

  // User Profile Management
  async getUserProfile(userId: string): Promise<UserProfile | null> {
    const doc = await this._db.collection('users').doc(userId).get();
    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      userId,
      email: data.email,
      primaryAccountId: data.primaryAccountId,
      defaultAccountId: data.defaultAccountId,
      isAdmin: data.isAdmin,
      subscription: data.subscription,
      createdAt: data.createdAt?.toDate(),
      updatedAt: data.updatedAt?.toDate(),
    };
  }

  async isPremiumUser(userId: string): Promise<boolean> {
    const userProfile = await this.getUserProfile(userId);
    if (isPremiumProfile(userProfile)) return true;
    return this.hasBetaPremiumAccess(userProfile?.email);
  }

  /**
   * Beta testers can be granted premium via betaUsers/{email}.premiumAccess === true
   */
  async hasBetaPremiumAccess(email: string | undefined): Promise<boolean> {
    if (!email) return false;
    try {
      const doc = await this._db.collection('betaUsers').doc(email).get();
      const granted = doc.exists && doc.data()?.premiumAccess === true;
      if (granted) logger.info(`Premium access granted to beta tester: ${email}`);
      return granted;
    } catch (error) {
      logger.error(`[hasBetaPremiumAccess] Failed to read betaUsers/${email}:`, error);
      return false;
    }
  }

  /**
   * Get user's billing period info from their subscription
   */
  async getUserBillingPeriod(userId: string): Promise<{ periodStart: Date | null; periodEnd: Date | null; isActive: boolean }> {
    const userProfile = await this.getUserProfile(userId);
    const sub = userProfile?.subscription;

    if (!sub || !await this.isPremiumUser(userId)) {
      return { periodStart: null, periodEnd: null, isActive: false };
    }

    // Roll stale periods forward (manually granted plans are never renewed by Stripe)
    const { periodStart, periodEnd } = currentBillingPeriod(
      toDate(sub.currentPeriodStart) || null,
      toDate(sub.currentPeriodEnd) || null
    );

    return {
      periodStart,
      periodEnd,
      isActive: true
    };
  }

  async updateUserProfile(userId: string, updates: Partial<UserProfile>): Promise<void> {
    await this._db.collection('users').doc(userId).set(updates, { merge: true });
  }

  async isAdminUser(userId: string): Promise<boolean> {
    const userProfile = await this.getUserProfile(userId);
    const isAdminValue = userProfile?.isAdmin;

    // Log for debugging
    logger.info(`[isAdminUser] userId: ${userId}, isAdmin value: ${isAdminValue}, type: ${typeof isAdminValue}`);

    // Check database flag - handle both boolean true and string 'true'
    if (isAdminValue === true || String(isAdminValue) === 'true') {
      return true;
    }

    return false;
  }

  async getAccountLimits(userId: string): Promise<{ current: number; limit: number; canAddMore: boolean }> {
    return this.getChannelAccountLimits(userId, 'threads');
  }

  // Brand Profile Management
  async saveBrandProfile(brandProfile: Omit<BrandProfile, 'createdAt' | 'updatedAt'>): Promise<void> {
    // Use brandSetId for brand set profiles, fallback to accountId for backward compatibility, then 'profile'
    const docId = (brandProfile as any).brandSetId || (brandProfile as any).accountId || 'profile';
    logger.info(`[saveBrandProfile] Saving profile with docId: ${docId}, brandSetId: ${(brandProfile as any).brandSetId}, accountId: ${(brandProfile as any).accountId}`);
    const docRef = this._db.collection('users').doc(brandProfile.userId).collection('brandProfile').doc(docId);

    const doc = await docRef.get();

    if (doc.exists) {
      await docRef.update({
        ...brandProfile,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        ...brandProfile,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  async getBrandProfile(userId: string, lookupId?: string, useFallback: boolean = true): Promise<BrandProfile | null> {
    // lookupId can be brandSetId or accountId - use it directly as docId, fallback to 'profile' for backward compatibility
    const docId = lookupId || 'profile';

    logger.info(`[getBrandProfile] Looking for profile: userId=${userId}, lookupId=${lookupId}, docId=${docId}, useFallback=${useFallback}`);

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('brandProfile')
      .doc(docId)
      .get();

    logger.info(`[getBrandProfile] Doc with id=${docId} exists: ${doc.exists}`);

    if (doc.exists) {
      const data = doc.data()!;
      logger.info(`[getBrandProfile] Found profile with brandName: ${data.brandName}`);
      return {
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date(),
      } as BrandProfile;
    }

    // If lookupId is an accountId, check if this account belongs to any brandSet that has a profile
    if (lookupId && lookupId.includes('_')) {
      try {
        const brandSets = await this.getBrandSets(userId);
        const matchingBrandSet = brandSets.find((bs) => {
          if (!bs.slots) return false;
          return Object.values(bs.slots).some((slotVal) => slotVal === lookupId);
        });
        if (matchingBrandSet?.id) {
          logger.info(`[getBrandProfile] Account ${lookupId} is assigned to brandSet ${matchingBrandSet.id} (${matchingBrandSet.name}). Checking brandSet profile...`);
          const brandSetDoc = await this._db
            .collection('users')
            .doc(userId)
            .collection('brandProfile')
            .doc(matchingBrandSet.id)
            .get();
          if (brandSetDoc.exists) {
            const data = brandSetDoc.data()!;
            logger.info(`[getBrandProfile] Found profile for parent brandSet ${matchingBrandSet.id}: ${data.brandName}`);
            return {
              ...data,
              createdAt: data.createdAt?.toDate?.() || new Date(),
              updatedAt: data.updatedAt?.toDate?.() || new Date(),
            } as BrandProfile;
          }
        }
      } catch (err) {
        logger.warn('[getBrandProfile] Error finding parent brandSet for account:', err);
      }
    }

    // Fallback to legacy 'profile' doc only if useFallback is true and it doesn't conflict with another account/brand
    if (lookupId && useFallback) {
      logger.info(`[getBrandProfile] Checking fallback 'profile' doc...`);
      const generalDoc = await this._db
        .collection('users')
        .doc(userId)
        .collection('brandProfile')
        .doc('profile')
        .get();

      if (generalDoc.exists) {
        const generalData = generalDoc.data()!;
        // Do NOT use fallback if it is explicitly bound to a different account or brandSet
        if (
          (generalData.accountId && generalData.accountId !== lookupId) ||
          (generalData.brandSetId && generalData.brandSetId !== lookupId)
        ) {
          logger.info(`[getBrandProfile] Fallback 'profile' is bound to account ${generalData.accountId} / brandSet ${generalData.brandSetId}, which does not match lookupId ${lookupId}. Skipping fallback.`);
          return null;
        }

        logger.info(`[getBrandProfile] Returning fallback profile with brandName: ${generalData.brandName}`);
        return {
          ...generalData,
          createdAt: generalData.createdAt?.toDate?.() || new Date(),
          updatedAt: generalData.updatedAt?.toDate?.() || new Date(),
        } as BrandProfile;
      }
    }

    logger.info(`[getBrandProfile] No profile found, returning null`);
    return null;
  }

  async isBrandSetupCompleted(userId: string): Promise<boolean> {
    const brandProfile = await this.getBrandProfile(userId);
    return brandProfile?.setupCompleted || false;
  }

  /**
   * Get follower snapshots for an account
   * @param accountId - Threads account ID
   * @param since - Optional cutoff date (only return snapshots after this date)
   * @returns Array of follower snapshots ordered by date descending
   */
  async getFollowerSnapshots(accountId: string, since?: Date): Promise<Array<{ date: string; count: number }>> {
    try {
      let query = this._db
        .collectionGroup('followerSnapshots')
        .where('accountId', '==', accountId)
        .orderBy('date', 'desc');

      if (since) {
        query = query.where('date', '>=', since.toISOString());
      }

      const snapshot = await query.limit(100).get();

      return snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          date: data.date,
          count: data.count
        };
      });
    } catch (error) {
      logger.error(`Error getting follower snapshots for account ${accountId}:`, error);
      return [];
    }
  }

  /**
   * Save a follower snapshot for an account
   * @param accountId - Threads account ID
   * @param count - Current follower count
   * @returns The created snapshot ID
   */
  async saveFollowerSnapshot(accountId: string, count: number): Promise<string> {
    try {
      // Get the account to find the userId
      const account = await this.getThreadsAccount(accountId);
      if (!account) {
        throw new Error(`Account ${accountId} not found`);
      }

      const snapshotRef = this._db
        .collection('users')
        .doc(account.userId)
        .collection('threadsAccounts')
        .doc(accountId)
        .collection('followerSnapshots')
        .doc();

      const now = new Date();
      await snapshotRef.set({
        accountId,
        count,
        date: now.toISOString(),
        createdAt: FieldValue.serverTimestamp(),
      });

      logger.info(`Saved follower snapshot for account ${accountId}: ${count} followers`);
      return snapshotRef.id;
    } catch (error) {
      logger.error(`Error saving follower snapshot for account ${accountId}:`, error);
      throw error;
    }
  }

  // ============================================
  // BLUESKY ACCOUNTS - Multi-Channel Support
  // ============================================

  // Bluesky Account interface
  // Stored in: users/{userId}/blueskyAccounts/{accountId}

  async addBlueskyAccount(
    userId: string,
    profile: {
      did: string;
      handle: string;
      displayName: string;
      avatarUrl?: string;
    },
    credentials: {
      appPassword: string;
      accessJwt: string;
      refreshJwt: string;
    },
    options: { isPrimary?: boolean } = {}
  ): Promise<string> {
    const accountId = `${userId}_${profile.did}`;

    // Check plan limits before adding
    const isPremium = await this.isPremiumUser(userId);
    const existingAccounts = await this.getUserBlueskyAccounts(userId);

    if (!isPremium && existingAccounts.length >= 1) {
      throw new Error('Free users are limited to 1 Bluesky account. Upgrade to Premium for multiple accounts.');
    }

    if (isPremium && existingAccounts.length >= 3) {
      throw new Error('Premium users are limited to 3 Bluesky accounts per channel.');
    }

    const isFirstAccount = existingAccounts.length === 0;
    const isPrimary = options.isPrimary !== undefined ? options.isPrimary : isFirstAccount;

    const accountData = {
      userId,
      blueskyDid: profile.did,
      handle: profile.handle,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl || null,
      status: 'active',
      isPrimary,
      connectedAt: new Date(),
      lastSyncedAt: new Date(),
      channelType: 'bluesky',
    };

    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .doc(accountId);

    const doc = await docRef.get();

    if (doc.exists) {
      await docRef.update({
        ...accountData,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        ...accountData,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Save token
    await this.saveBlueskyToken(userId, accountId, credentials);

    // If setting as primary, update user profile and unset others
    if (isPrimary) {
      await this.setPrimaryBlueskyAccount(userId, accountId);
    }

    logger.info(`Bluesky account connected: ${accountId} for user ${userId}, handle: @${profile.handle}`);
    return accountId;
  }

  async getBlueskyAccount(accountId: string): Promise<BlueskyAccount | null> {
    const sep = accountId.lastIndexOf('_');
    const userId = sep > 0 ? accountId.slice(0, sep) : accountId;

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      ...data,
      connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
      lastSyncedAt: data.lastSyncedAt?.toDate(),
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      isPrimary: data.isPrimary || false,
    } as BlueskyAccount;
  }

  async getUserBlueskyAccounts(userId: string): Promise<BlueskyAccount[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .get();

    const accounts = snapshot.docs.map(doc => {
      const data = doc.data();
      const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(0);
      const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate() : createdAt;
      const connectedAt = data.connectedAt?.toDate ? data.connectedAt.toDate() : createdAt;
      const lastSyncedAt = data.lastSyncedAt?.toDate ? data.lastSyncedAt.toDate() : undefined;

      return {
        ...data,
        connectedAt,
        lastSyncedAt,
        createdAt,
        updatedAt,
        isPrimary: data.isPrimary || false,
      } as BlueskyAccount;
    });

    return accounts.sort((a, b) => {
      if (a.isPrimary === b.isPrimary) {
        return (b.connectedAt?.getTime?.() || 0) - (a.connectedAt?.getTime?.() || 0);
      }
      return a.isPrimary ? -1 : 1;
    });
  }

  async setPrimaryBlueskyAccount(userId: string, accountId: string): Promise<void> {
    const batch = this._db.batch();

    // Unset isPrimary for all existing accounts
    const accounts = await this.getUserBlueskyAccounts(userId);
    for (const account of accounts) {
      if (account.isPrimary) {
        const docRef = this._db
          .collection('users')
          .doc(userId)
          .collection('blueskyAccounts')
          .doc(`${userId}_${account.blueskyDid}`);
        batch.update(docRef, { isPrimary: false });
      }
    }

    // Set the new primary account
    const newPrimaryRef = this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .doc(accountId);
    batch.update(newPrimaryRef, { isPrimary: true });

    await batch.commit();
  }

  async removeBlueskyAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getBlueskyAccount(accountId);
    if (!account || account.userId !== userId) {
      throw new Error('Account not found or access denied');
    }

    const batch = this._db.batch();

    // Mark account as disconnected
    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .doc(accountId);
    batch.update(accountRef, { status: 'disconnected', updatedAt: FieldValue.serverTimestamp() });

    // Delete token
    const tokenRef = this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyTokens')
      .doc(accountId);
    batch.delete(tokenRef);

    // If primary, reassign
    if (account.isPrimary) {
      const remainingAccounts = (await this.getUserBlueskyAccounts(userId))
        .filter(a => a.status === 'active' && `${userId}_${a.blueskyDid}` !== accountId);

      if (remainingAccounts.length > 0) {
        const newPrimaryRef = this._db
          .collection('users')
          .doc(userId)
          .collection('blueskyAccounts')
          .doc(`${userId}_${remainingAccounts[0].blueskyDid}`);
        batch.update(newPrimaryRef, { isPrimary: true });
      }
    }

    await batch.commit();
    logger.info(`Bluesky account removed: ${accountId}`);
  }

  async updateBlueskyAccountSyncTime(userId: string, accountId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyAccounts')
      .doc(accountId)
      .update({
        lastSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // Bluesky Tokens
  async saveBlueskyToken(
    userId: string,
    accountId: string,
    credentials: {
      appPassword: string;
      accessJwt: string;
      refreshJwt: string;
    }
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyTokens')
      .doc(accountId)
      .set({
        accountId,
        appPassword: encrypt(credentials.appPassword),
        accessJwt: encrypt(credentials.accessJwt),
        refreshJwt: encrypt(credentials.refreshJwt),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async getBlueskyToken(userId: string, accountId: string): Promise<{
    appPassword: string;
    accessJwt: string;
    refreshJwt: string;
  } | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyTokens')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      appPassword: readCredential(data.appPassword),
      accessJwt: readCredential(data.accessJwt),
      refreshJwt: readCredential(data.refreshJwt),
    };
  }

  async updateBlueskySession(
    userId: string,
    accountId: string,
    session: { accessJwt: string; refreshJwt: string }
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('blueskyTokens')
      .doc(accountId)
      .update({
        accessJwt: encrypt(session.accessJwt),
        refreshJwt: encrypt(session.refreshJwt),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // Bluesky Posts
  async upsertBlueskyPosts(
    userId: string,
    accountId: string,
    posts: Array<{
      id: string;
      text?: string;
      permalink: string;
      timestamp: string;
      metrics?: {
        likes?: number;
        replies?: number;
        reposts?: number;
        quotes?: number;
      };
    }>
  ): Promise<number> {
    const writes: SyncedPostWrite[] = [];
    let count = 0;

    for (const post of posts) {
      // Use URI as unique ID (sanitized for Firestore)
      const postId = post.id.replace(/[\/:.]/g, '_');
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('blueskyPosts')
        .doc(postId);

      const postData = {
        userId,
        accountId,
        blueskyPostUri: post.id,
        url: post.permalink,
        publishedAt: new Date(post.timestamp),
        text: post.text || '',
        metrics: post.metrics || {},
        postType: 'user_post',
        creationMethod: 'channel_sync',
        channelType: 'bluesky',
        ingestedAt: new Date(),
        updatedAt: new Date(),
      };

      writes.push(await this.buildSyncedPostWrite(docRef, postData, 'text'));
      count++;
    }

    await this.commitSyncedPostWrites(writes);
    return count;
  }

  async getBlueskyPosts(
    accountId: string,
    limit: number = 50,
    before?: Date
  ): Promise<any[]> {
    return this.queryAccountPostsPage('blueskyPosts', accountId, limit, { before });
  }

  // ============================================
  // INSTAGRAM ACCOUNTS - Multi-Channel Support
  // ============================================

  // Instagram Account interface
  // Stored in: users/{userId}/instagramAccounts/{accountId}

  async addInstagramAccount(
    userId: string,
    profile: {
      instagramUserId: string;
      username: string;
      name?: string;
      profilePictureUrl?: string;
      accountType: 'BUSINESS' | 'MEDIA_CREATOR' | string;
      pageId?: string; // Facebook Page ID (needed for token refresh)
      pageName?: string; // Facebook Page name
    },
    accessToken: string,
    tokenExpiresAt: Date,
    permissions: string[] = [],
    options: { isPrimary?: boolean } = {}
  ): Promise<string> {
    const accountId = `${userId}_${profile.instagramUserId}`;

    // Check plan limits before adding
    const isPremium = await this.isPremiumUser(userId);
    const existingAccounts = await this.getUserInstagramAccounts(userId);

    // Check for duplicate account (same Instagram user already connected)
    const duplicateAccount = existingAccounts.find(
      acc => acc.instagramUserId === profile.instagramUserId && acc.status === 'active'
    );
    if (duplicateAccount) {
      logger.info(`Instagram account @${profile.username} already connected, updating token...`);
      // Update existing account's token instead of creating duplicate
      await this.updateInstagramToken(userId, accountId, accessToken, tokenExpiresAt);
      await this._db
        .collection('users')
        .doc(userId)
        .collection('instagramAccounts')
        .doc(accountId)
        .update({
          status: 'active',
          tokenExpiresAt,
          updatedAt: FieldValue.serverTimestamp(),
        });
      return accountId;
    }

    // Count only active accounts for limit check
    const activeAccounts = existingAccounts.filter(acc => acc.status === 'active');

    if (!isPremium && activeAccounts.length >= 1) {
      throw new Error('Free users are limited to 1 Instagram account. Upgrade to Premium for multiple accounts.');
    }

    if (isPremium && activeAccounts.length >= 3) {
      throw new Error('Premium users are limited to 3 Instagram accounts per channel.');
    }

    const isFirstAccount = activeAccounts.length === 0;
    const isPrimary = options.isPrimary !== undefined ? options.isPrimary : isFirstAccount;

    const accountData = {
      userId,
      instagramUserId: profile.instagramUserId,
      username: profile.username,
      name: profile.name || null,
      profilePictureUrl: profile.profilePictureUrl || null,
      accountType: profile.accountType,
      pageId: profile.pageId || null, // Facebook Page ID for token management
      pageName: profile.pageName || null, // Facebook Page name for display
      status: 'active',
      isPrimary,
      tokenExpiresAt,
      connectedAt: new Date(),
      lastSyncedAt: new Date(),
      channelType: 'instagram',
    };

    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId);

    const doc = await docRef.get();

    if (doc.exists) {
      await docRef.update({
        ...accountData,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        ...accountData,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Save token
    await this.saveInstagramToken(userId, accountId, accessToken, permissions, tokenExpiresAt);

    // If setting as primary, update user profile and unset others
    if (isPrimary) {
      await this.setPrimaryInstagramAccount(userId, accountId);
    }

    logger.info(`Instagram account connected: ${accountId} for user ${userId}, username: @${profile.username}`);
    return accountId;
  }

  async getInstagramAccount(accountId: string): Promise<InstagramAccount | null> {
    const sep = accountId.lastIndexOf('_');
    const userId = sep > 0 ? accountId.slice(0, sep) : accountId;

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      ...data,
      connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
      lastSyncedAt: data.lastSyncedAt?.toDate(),
      tokenExpiresAt: data.tokenExpiresAt?.toDate(),
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      isPrimary: data.isPrimary || false,
    } as InstagramAccount;
  }

  async getUserInstagramAccounts(userId: string): Promise<InstagramAccount[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .get();

    const accounts = snapshot.docs.map(doc => {
      const data = doc.data();
      const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(0);
      const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate() : createdAt;
      const connectedAt = data.connectedAt?.toDate ? data.connectedAt.toDate() : createdAt;
      const lastSyncedAt = data.lastSyncedAt?.toDate ? data.lastSyncedAt.toDate() : undefined;
      const tokenExpiresAt = data.tokenExpiresAt?.toDate ? data.tokenExpiresAt.toDate() : undefined;

      return {
        ...data,
        connectedAt,
        lastSyncedAt,
        tokenExpiresAt,
        createdAt,
        updatedAt,
        isPrimary: data.isPrimary || false,
      } as InstagramAccount;
    });

    return accounts
      .filter((a: InstagramAccount) => a.status !== 'disconnected')
      .sort((a, b) => {
        if (a.isPrimary === b.isPrimary) {
          return (b.connectedAt?.getTime?.() || 0) - (a.connectedAt?.getTime?.() || 0);
        }
        return a.isPrimary ? -1 : 1;
      });
  }

  async setPrimaryInstagramAccount(userId: string, accountId: string): Promise<void> {
    // Use a transaction to prevent race conditions when multiple requests
    // try to set primary account simultaneously
    const accountsRef = this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts');

    await this._db.runTransaction(async (transaction) => {
      // Read all accounts within transaction
      const snapshot = await transaction.get(accountsRef);

      // Unset isPrimary for all existing accounts
      for (const doc of snapshot.docs) {
        const data = doc.data();
        if (data.isPrimary && doc.id !== accountId) {
          transaction.update(doc.ref, { isPrimary: false, updatedAt: FieldValue.serverTimestamp() });
        }
      }

      // Set the new primary account
      const newPrimaryRef = accountsRef.doc(accountId);
      const newPrimaryDoc = await transaction.get(newPrimaryRef);

      if (!newPrimaryDoc.exists) {
        throw new Error(`Account ${accountId} not found`);
      }

      transaction.update(newPrimaryRef, { isPrimary: true, updatedAt: FieldValue.serverTimestamp() });
    });
  }

  async removeInstagramAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getInstagramAccount(accountId);
    if (!account || account.userId !== userId) {
      throw new Error('Account not found or access denied');
    }

    const batch = this._db.batch();

    // Mark account as disconnected
    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId);
    batch.update(accountRef, { status: 'disconnected', updatedAt: FieldValue.serverTimestamp() });

    // Delete token
    const tokenRef = this._db
      .collection('users')
      .doc(userId)
      .collection('instagramTokens')
      .doc(accountId);
    batch.delete(tokenRef);

    // If primary, reassign
    if (account.isPrimary) {
      const remainingAccounts = (await this.getUserInstagramAccounts(userId))
        .filter(a => a.status === 'active' && `${userId}_${a.instagramUserId}` !== accountId);

      if (remainingAccounts.length > 0) {
        const newPrimaryRef = this._db
          .collection('users')
          .doc(userId)
          .collection('instagramAccounts')
          .doc(`${userId}_${remainingAccounts[0].instagramUserId}`);
        batch.update(newPrimaryRef, { isPrimary: true });
      }
    }

    await batch.commit();
    logger.info(`Instagram account removed: ${accountId}`);
  }

  async updateInstagramAccountSyncTime(userId: string, accountId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId)
      .update({
        lastSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async updateInstagramAccountFollowerCount(accountId: string, followersCount: number): Promise<void> {
    const sep = accountId.lastIndexOf('_');
    const userId = sep > 0 ? accountId.slice(0, sep) : accountId;

    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId)
      .update({
        followersCount,
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // Instagram Tokens
  async saveInstagramToken(
    userId: string,
    accountId: string,
    accessToken: string,
    permissions: string[],
    expiresAt: Date
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramTokens')
      .doc(accountId)
      .set({
        accountId,
        accessToken: encrypt(accessToken),
        permissions,
        expiresAt,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async getInstagramToken(userId: string, accountId: string): Promise<{
    accessToken: string;
    permissions: string[];
    expiresAt: Date;
  } | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramTokens')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      accessToken: readCredential(data.accessToken),
      permissions: data.permissions || [],
      expiresAt: data.expiresAt?.toDate(),
    };
  }

  async getValidInstagramToken(userId: string, accountId: string): Promise<string | null> {
    const tokenData = await this.getInstagramToken(userId, accountId);
    if (!tokenData) return null;

    // Check if token is expired (with 1 day buffer)
    const bufferMs = 24 * 60 * 60 * 1000; // 1 day
    if (tokenData.expiresAt && tokenData.expiresAt.getTime() < Date.now() + bufferMs) {
      return null; // Token expired or about to expire
    }

    return tokenData.accessToken;
  }

  async updateInstagramToken(
    userId: string,
    accountId: string,
    accessToken: string,
    expiresAt: Date
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramTokens')
      .doc(accountId)
      .update({
        accessToken: encrypt(accessToken),
        expiresAt,
        updatedAt: FieldValue.serverTimestamp(),
      });

    // Also update token expiry on the account
    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId)
      .update({
        tokenExpiresAt: expiresAt,
        status: 'active', // Restore active status on successful token update
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  /**
   * Mark an Instagram account as invalid when token refresh fails
   * This prevents repeated failed API calls with an invalid token
   */
  async markInstagramAccountInvalid(userId: string, accountId: string, reason?: string): Promise<void> {
    logger.info(`Marking Instagram account ${accountId} as invalid. Reason: ${reason || 'Token refresh failed'}`);

    await this._db
      .collection('users')
      .doc(userId)
      .collection('instagramAccounts')
      .doc(accountId)
      .update({
        status: 'invalid',
        invalidReason: reason || 'Token refresh failed',
        invalidatedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // Instagram Posts
  async upsertInstagramPosts(
    userId: string,
    accountId: string,
    posts: Array<{
      id: string;
      text?: string;
      permalink: string;
      timestamp: string;
      mediaType?: string;
      mediaUrl?: string;
      thumbnailUrl?: string;
      metrics?: {
        impressions?: number;
        views?: number;
        likes?: number;
        replies?: number;
      };
    }>
  ): Promise<number> {
    const writes: SyncedPostWrite[] = [];
    let count = 0;

    for (const post of posts) {
      const postId = post.id.replace(/[\/:.]/g, '_');
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('instagramPosts')
        .doc(postId);

      const postData: Record<string, any> = {
        userId,
        accountId,
        instagramPostId: post.id,
        url: post.permalink,
        publishedAt: new Date(post.timestamp),
        text: post.text || '',
        metrics: post.metrics || {},
        postType: 'user_post',
        creationMethod: 'channel_sync',
        channelType: 'instagram',
        ingestedAt: new Date(),
        updatedAt: new Date(),
      };
      // Only add optional fields if they are defined (Firestore doesn't accept undefined)
      if (post.mediaType !== undefined) postData.mediaType = post.mediaType;
      if (post.mediaUrl !== undefined) postData.mediaUrl = post.mediaUrl;
      if (post.thumbnailUrl !== undefined) postData.thumbnailUrl = post.thumbnailUrl;

      writes.push(await this.buildSyncedPostWrite(docRef, postData, 'text'));
      count++;
    }

    await this.commitSyncedPostWrites(writes);
    return count;
  }

  async getInstagramPosts(
    accountId: string,
    limit: number = 50,
    before?: Date
  ): Promise<any[]> {
    return this.queryAccountPostsPage('instagramPosts', accountId, limit, { before });
  }

  // ============================================
  // FACEBOOK METHODS
  // ============================================

  /**
   * Save Facebook user token (long-lived token)
   */
  async saveFacebookUserToken(
    userId: string,
    tokenData: {
      facebookUserId: string;
      name: string;
      email?: string;
      accessToken: string;
      expiresAt: Date;
    }
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookTokens')
      .doc('user')
      .set({
        ...tokenData,
        accessToken: encrypt(tokenData.accessToken),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    logger.info(`Facebook user token saved for user ${userId}`);
  }

  /**
   * Get Facebook user token
   */
  async getFacebookUserToken(userId: string): Promise<FacebookUserToken | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookTokens')
      .doc('user')
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      userId,
      facebookUserId: data.facebookUserId,
      name: data.name,
      email: data.email,
      accessToken: readCredential(data.accessToken),
      expiresAt: data.expiresAt.toDate(),
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
    };
  }

  /**
   * Add a Facebook Page for a user
   */
  async addFacebookPage(
    userId: string,
    pageData: {
      pageId: string;
      name: string;
      accessToken: string;
      category?: string;
      pictureUrl?: string;
    }
  ): Promise<void> {
    const accountId = `${userId}_${pageData.pageId}`;
    const isPremium = await this.isPremiumUser(userId);
    const existingPages = await this.getUserFacebookPages(userId);
    const freeLimit = 1;
    const premiumLimit = 3;

    if (!isPremium && existingPages.length >= freeLimit) {
      throw new Error('Free users are limited to 1 Facebook Page. Upgrade to Premium for multiple pages.');
    }
    if (isPremium && existingPages.length >= premiumLimit) {
      throw new Error('Premium users are limited to 3 Facebook Pages.');
    }

    const isFirstPage = existingPages.length === 0;

    await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .doc(accountId)
      .set({
        pageId: pageData.pageId,
        name: pageData.name,
        accessToken: encrypt(pageData.accessToken),
        category: pageData.category || '',
        pictureUrl: pageData.pictureUrl || '',
        status: 'active',
        isPrimary: isFirstPage,
        connectedAt: FieldValue.serverTimestamp(),
        channelType: 'facebook',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    if (!isFirstPage && existingPages.every(p => !p.isPrimary)) {
      await this.setPrimaryFacebookPage(userId, pageData.pageId);
    }

    logger.info(`Facebook page connected: ${pageData.name} (${pageData.pageId}) for user ${userId}`);
  }

  /**
   * Get a specific Facebook Page
   */
  async getFacebookPage(userId: string, pageId: string): Promise<FacebookPage | null> {
    const accountId = `${userId}_${pageId}`;

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      userId,
      pageId: data.pageId,
      name: data.name,
      accessToken: readCredential(data.accessToken),
      category: data.category,
      pictureUrl: data.pictureUrl,
      status: data.status,
      isPrimary: data.isPrimary || false,
      connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
      lastSyncedAt: data.lastSyncedAt?.toDate(),
      followersCount: data.followersCount,
      channelType: 'facebook',
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
    };
  }

  /**
   * Get all Facebook Pages for a user
   */
  async getUserFacebookPages(userId: string): Promise<FacebookPage[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .orderBy('createdAt', 'desc')
      .get();

    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        userId,
        pageId: data.pageId,
        name: data.name,
        accessToken: readCredential(data.accessToken),
        category: data.category,
        pictureUrl: data.pictureUrl,
        status: data.status,
        isPrimary: data.isPrimary || false,
        connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
        lastSyncedAt: data.lastSyncedAt?.toDate(),
        followersCount: data.followersCount,
        channelType: 'facebook',
        createdAt: data.createdAt.toDate(),
        updatedAt: data.updatedAt.toDate(),
      };
    });
  }

  /**
   * Set a Facebook Page as primary
   */
  async setPrimaryFacebookPage(userId: string, pageId: string): Promise<void> {
    const pages = await this.getUserFacebookPages(userId);
    const batch = this._db.batch();

    for (const page of pages) {
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('facebookPages')
        .doc(`${userId}_${page.pageId}`);

      if (page.pageId === pageId) {
        batch.update(docRef, { isPrimary: true, updatedAt: FieldValue.serverTimestamp() });
      } else if (page.isPrimary) {
        batch.update(docRef, { isPrimary: false, updatedAt: FieldValue.serverTimestamp() });
      }
    }

    await batch.commit();
    logger.info(`Primary Facebook page set to ${pageId} for user ${userId}`);
  }

  /**
   * Remove/disconnect a Facebook Page
   */
  async removeFacebookPage(userId: string, pageId: string): Promise<void> {
    const accountId = `${userId}_${pageId}`;
    const page = await this.getFacebookPage(userId, pageId);

    if (!page) {
      const altRef = this._db
        .collection('users')
        .doc(userId)
        .collection('facebookPages')
        .doc(pageId);
      const altDoc = await altRef.get();
      if (altDoc.exists) {
        await altRef.delete();
        return;
      }
      throw new Error(`Page not found: ${accountId}`);
    }

    if (page.isPrimary) {
      const remainingPages = (await this.getUserFacebookPages(userId))
        .filter(p => p.pageId !== pageId);

      if (remainingPages.length > 0) {
        const newPrimaryRef = this._db
          .collection('users')
          .doc(userId)
          .collection('facebookPages')
          .doc(`${userId}_${remainingPages[0].pageId}`);
        await newPrimaryRef.update({ isPrimary: true });
      }
    }

    await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .doc(accountId)
      .delete();

    logger.info(`Facebook page disconnected: ${pageId} for user ${userId}`);
  }

  /**
   * Update Facebook Page token
   */
  async updateFacebookPageToken(userId: string, pageId: string, newToken: string): Promise<void> {
    const accountId = `${userId}_${pageId}`;
    await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .doc(accountId)
      .update({
        accessToken: encrypt(newToken),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  /**
   * Get valid token for a Facebook Page
   */
  async getValidFacebookPageToken(userId: string, pageId: string): Promise<string | null> {
    const page = await this.getFacebookPage(userId, pageId);
    if (!page || page.status !== 'active') return null;
    return page.accessToken;
  }

  /**
   * Update Facebook page followers count
   */
  async updateFacebookPageFollowers(userId: string, pageId: string, followersCount: number): Promise<void> {
    const accountId = `${userId}_${pageId}`;
    await this._db
      .collection('users')
      .doc(userId)
      .collection('facebookPages')
      .doc(accountId)
      .update({
        followersCount,
        lastSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // ============================================
  // MASTODON ACCOUNTS - Multi-Channel Support
  // ============================================

  // Mastodon OAuth State Management
  async saveMastodonOAuthState(state: {
    state: string;
    uid: string;
    redirectUri: string;
    isPrimary?: boolean;
    instance: string;
    clientId: string;
    clientSecret: string;
    createdAt: Date;
  }): Promise<void> {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes TTL
    await this._db
      .collection('users')
      .doc(state.uid)
      .collection('oauthStates')
      .doc('mastodon')
      .collection('states')
      .doc(state.state)
      .set({
        ...state,
        clientSecret: encrypt(state.clientSecret),
        platform: 'mastodon',
        expiresAt,
        createdAt: FieldValue.serverTimestamp(),
      });
  }

  async getMastodonOAuthState(state: string): Promise<{
    state: string;
    uid: string;
    redirectUri: string;
    isPrimary?: boolean;
    instance: string;
    clientId: string;
    clientSecret: string;
  } | null> {
    try {
      const snapshot = await this._db
        .collectionGroup('states')
        .where('state', '==', state)
        .where('platform', '==', 'mastodon')
        .limit(1)
        .get();

      if (snapshot.empty) return null;

      const data = snapshot.docs[0].data();
      return {
        state: data.state,
        uid: data.uid,
        redirectUri: data.redirectUri,
        isPrimary: data.isPrimary,
        instance: data.instance,
        clientId: data.clientId,
        clientSecret: readCredential(data.clientSecret),
      };
    } catch (error) {
      logger.error('Error getting Mastodon OAuth state:', error);
      return null;
    }
  }

  async deleteMastodonOAuthState(state: string): Promise<void> {
    try {
      const snapshot = await this._db
        .collectionGroup('states')
        .where('state', '==', state)
        .where('platform', '==', 'mastodon')
        .limit(1)
        .get();

      if (!snapshot.empty) {
        await snapshot.docs[0].ref.delete();
      }
    } catch (error) {
      logger.error('Error deleting Mastodon OAuth state:', error);
    }
  }

  // Mastodon Accounts
  async addMastodonAccount(
    userId: string,
    mastodonUserId: string,
    handle: string,
    displayName: string,
    avatarUrl: string | undefined,
    instance: string,
    isPrimary?: boolean
  ): Promise<string> {
    // Clean instance for use in accountId
    const cleanInstance = instance.replace(/^https?:\/\//, '').replace(/\//g, '_');
    const accountId = `${userId}_${mastodonUserId}_${cleanInstance}`;

    // Check plan limits before adding
    const isPremium = await this.isPremiumUser(userId);
    const existingAccounts = await this.getUserMastodonAccounts(userId);
    const activeAccounts = existingAccounts.filter(acc => acc.status === 'active');

    if (!isPremium && activeAccounts.length >= 1) {
      throw new Error('Free users are limited to 1 Mastodon account. Upgrade to Premium for multiple accounts.');
    }

    if (isPremium && activeAccounts.length >= 3) {
      throw new Error('Premium users are limited to 3 Mastodon accounts per channel.');
    }

    const isFirstAccount = activeAccounts.length === 0;
    const shouldBePrimary = isPrimary !== undefined ? isPrimary : isFirstAccount;

    const accountData = {
      userId,
      mastodonUserId,
      handle,
      displayName,
      avatarUrl: avatarUrl || null,
      instance,
      status: 'active',
      isPrimary: shouldBePrimary,
      connectedAt: new Date(),
      lastSyncedAt: new Date(),
      channelType: 'mastodon',
    };

    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .doc(accountId);

    const doc = await docRef.get();

    if (doc.exists) {
      await docRef.update({
        ...accountData,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        ...accountData,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // If setting as primary, update others
    if (shouldBePrimary) {
      await this.setPrimaryMastodonAccount(userId, accountId);
    }

    logger.info(`Mastodon account connected: ${accountId} for user ${userId}, handle: @${handle}`);
    return accountId;
  }

  async getMastodonAccount(accountId: string): Promise<MastodonAccount | null> {
    // accountId format: {userId}_{mastodonUserId}_{instance}
    const parts = accountId.split('_');
    const userId = parts[0];

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      ...data,
      connectedAt: data.connectedAt?.toDate() || data.createdAt.toDate(),
      lastSyncedAt: data.lastSyncedAt?.toDate(),
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      isPrimary: data.isPrimary || false,
    } as MastodonAccount;
  }

  async getUserMastodonAccounts(userId: string): Promise<MastodonAccount[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .get();

    const accounts = snapshot.docs.map(doc => {
      const data = doc.data();
      const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(0);
      const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate() : createdAt;
      const connectedAt = data.connectedAt?.toDate ? data.connectedAt.toDate() : createdAt;
      const lastSyncedAt = data.lastSyncedAt?.toDate ? data.lastSyncedAt.toDate() : undefined;

      return {
        ...data,
        connectedAt,
        lastSyncedAt,
        createdAt,
        updatedAt,
        isPrimary: data.isPrimary || false,
      } as MastodonAccount;
    });

    return accounts
      .filter((a: MastodonAccount) => a.status !== 'disconnected')
      .sort((a, b) => {
        if (a.isPrimary === b.isPrimary) {
          return (b.connectedAt?.getTime?.() || 0) - (a.connectedAt?.getTime?.() || 0);
        }
        return a.isPrimary ? -1 : 1;
      });
  }

  async setPrimaryMastodonAccount(userId: string, accountId: string): Promise<void> {
    const batch = this._db.batch();

    // Unset isPrimary for all existing accounts
    const accounts = await this.getUserMastodonAccounts(userId);
    for (const account of accounts) {
      if (account.isPrimary) {
        const cleanInstance = account.instance.replace(/^https?:\/\//, '').replace(/\//g, '_');
        const docRef = this._db
          .collection('users')
          .doc(userId)
          .collection('mastodonAccounts')
          .doc(`${userId}_${account.mastodonUserId}_${cleanInstance}`);
        batch.update(docRef, { isPrimary: false });
      }
    }

    // Set the new primary account
    const newPrimaryRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .doc(accountId);
    batch.update(newPrimaryRef, { isPrimary: true });

    await batch.commit();
  }

  async removeMastodonAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getMastodonAccount(accountId);
    if (!account || account.userId !== userId) {
      throw new Error('Account not found or access denied');
    }

    const batch = this._db.batch();

    // Mark account as disconnected
    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .doc(accountId);
    batch.update(accountRef, { status: 'disconnected', updatedAt: FieldValue.serverTimestamp() });

    // Delete token
    const tokenRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonTokens')
      .doc(accountId);
    batch.delete(tokenRef);

    // If primary, reassign
    if (account.isPrimary) {
      const remainingAccounts = (await this.getUserMastodonAccounts(userId))
        .filter(a => a.status === 'active' && a.mastodonUserId !== account.mastodonUserId);

      if (remainingAccounts.length > 0) {
        const cleanInstance = remainingAccounts[0].instance.replace(/^https?:\/\//, '').replace(/\//g, '_');
        const newPrimaryRef = this._db
          .collection('users')
          .doc(userId)
          .collection('mastodonAccounts')
          .doc(`${userId}_${remainingAccounts[0].mastodonUserId}_${cleanInstance}`);
        batch.update(newPrimaryRef, { isPrimary: true });
      }
    }

    await batch.commit();
    logger.info(`Mastodon account removed: ${accountId}`);
  }

  async updateMastodonAccountSyncTime(userId: string, accountId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonAccounts')
      .doc(accountId)
      .update({
        lastSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  // Mastodon Tokens (encrypted at rest)
  async saveMastodonToken(
    userId: string,
    accountId: string,
    accessToken: string,
    permissions: string[],
    instance: string
  ): Promise<void> {
    // Encrypt the access token before storing
    const encAccessToken = encrypt(accessToken);

    await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonTokens')
      .doc(accountId)
      .set({
        accountId,
        encAccessToken, // Store encrypted token
        permissions,
        instance,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async getMastodonToken(userId: string, accountId: string): Promise<{
    accessToken: string;
    permissions: string[];
    instance: string;
  } | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonTokens')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    const accessToken = readCredential(data.encAccessToken ?? data.accessToken);
    if (!accessToken) return null;

    return {
      accessToken,
      permissions: data.permissions || [],
      instance: data.instance,
    };
  }

  // Mastodon Posts
  async upsertMastodonPosts(
    userId: string,
    accountId: string,
    posts: Array<{
      id: string;
      text?: string;
      permalink: string;
      timestamp: string;
      visibility?: string;
      metrics?: {
        favourites?: number;
        reblogs?: number;
        replies?: number;
      };
    }>
  ): Promise<number> {
    const writes: SyncedPostWrite[] = [];
    let count = 0;

    for (const post of posts) {
      const postId = post.id.replace(/[\/:.]/g, '_');
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('mastodonPosts')
        .doc(postId);

      const postData = {
        userId,
        accountId,
        mastodonPostId: post.id,
        url: post.permalink,
        publishedAt: new Date(post.timestamp),
        content: post.text || '',
        visibility: post.visibility || 'public',
        metrics: post.metrics || {},
        postType: 'user_post',
        creationMethod: 'mastodon_sync',
        channelType: 'mastodon',
        ingestedAt: new Date(),
        updatedAt: new Date(),
      };

      writes.push(await this.buildSyncedPostWrite(docRef, postData, 'content'));
      count++;
    }

    await this.commitSyncedPostWrites(writes);
    return count;
  }

  async getMastodonPosts(
    accountId: string,
    limit: number = 50,
    before?: Date
  ): Promise<any[]> {
    return this.queryAccountPostsPage('mastodonPosts', accountId, limit, { before });
  }

  // ============================================
  // CHANNEL-AGNOSTIC HELPERS
  // ============================================

  /**
   * Get account limits for any channel type
   */
  async getChannelAccountLimits(
    userId: string,
    channelType: 'threads' | 'bluesky' | 'instagram' | 'facebook' | 'mastodon' | 'telegram'
  ): Promise<{ current: number; limit: number; canAddMore: boolean }> {
    // Only admins can have multiple accounts per channel
    const isAdmin = await this.isAdminUser(userId);

    let currentAccounts: any[];
    if (channelType === 'threads') {
      currentAccounts = await this.getUserThreadsAccounts(userId);
    } else if (channelType === 'bluesky') {
      currentAccounts = await this.getUserBlueskyAccounts(userId);
    } else if (channelType === 'instagram') {
      currentAccounts = await this.getUserInstagramAccounts(userId);
    } else if (channelType === 'facebook') {
      currentAccounts = await this.getUserFacebookPages(userId);
    } else if (channelType === 'mastodon') {
      currentAccounts = await this.getUserMastodonAccounts(userId);
    } else if (channelType === 'telegram') {
      currentAccounts = await this.getUserTelegramAccounts(userId);
    } else {
      currentAccounts = [];
    }

    // Filter for active accounts - treat accounts without status field as active (backwards compatibility)
    // Also exclude 'disconnected' accounts explicitly
    const activeAccounts = currentAccounts.filter(
      (account: any) => !account.status || account.status === 'active'
    );

    // Per-channel limits:
    // - Admins: 10 accounts per channel
    // - Premium users: 3 accounts per channel (for Telegram only, others may vary)
    // - Free users: 1 account per channel
    let limit: number;
    if (isAdmin) {
      limit = 10;
    } else if (channelType === 'telegram') {
      // Telegram has specific premium limits
      const isPremium = await this.isPremiumUser(userId);
      limit = isPremium ? 3 : 1;
    } else {
      // Other channels: check premium status for potential future expansion
      const isPremium = await this.isPremiumUser(userId);
      limit = isPremium ? 3 : 1;
    }
    const current = activeAccounts.length;
    const canAddMore = current < limit;

    logger.info(`[getChannelAccountLimits] userId: ${userId}, channel: ${channelType}, isAdmin: ${isAdmin}, total: ${currentAccounts.length}, active: ${current}, limit: ${limit}, canAddMore: ${canAddMore}`);

    return { current, limit, canAddMore };
  }

  /**
   * Get all accounts across all channels for a user
   */
  async getAllUserAccounts(userId: string): Promise<{
    threads: ThreadsAccount[];
    bluesky: BlueskyAccount[];
    instagram: InstagramAccount[];
  }> {
    const [threads, bluesky, instagram] = await Promise.all([
      this.getUserThreadsAccounts(userId),
      this.getUserBlueskyAccounts(userId),
      this.getUserInstagramAccounts(userId),
    ]);

    return { threads, bluesky, instagram };
  }

  /**
   * Get scheduled posts across all channels
   */
  async getScheduledPostsForPublishing(now: Date, limit: number = 20): Promise<any[]> {
    const snapshot = await this._db
      .collectionGroup('scheduledPosts')
      .where('status', '==', 'scheduled')
      .where('scheduledFor', '<=', now)
      .orderBy('scheduledFor', 'asc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ref: doc.ref,
      ...doc.data(),
    }));
  }

  // ============================================
  // FREE TIER USAGE TRACKING
  // ============================================

  /**
   * Free tier limits - allowances for non-premium users, reset each calendar month
   */
  static FREE_TIER_LIMITS = {
    MONTHLY_ANALYSES: LIMITS.FREE_TIER.AI_ANALYSES,
    MONTHLY_GENERATED_POSTS: LIMITS.FREE_TIER.CONTENT_GENERATION,
    MONTHLY_IMPROVEMENTS: LIMITS.FREE_TIER.TEXT_IMPROVEMENTS,
  };

  private getFreeTierMonthlyDocRef(userId: string): FirebaseFirestore.DocumentReference {
    const currentMonth = new Date().toISOString().substring(0, 7); // YYYY-MM
    return this._db.collection('users').doc(userId).collection('freeTierUsage').doc(`monthly-${currentMonth}`);
  }

  /**
   * Get free tier usage for the current calendar month.
   * Usage is stored per month (freeTierUsage/monthly-YYYY-MM), so a new month starts at zero.
   */
  async getFreeTierUsage(userId: string): Promise<{
    analysesUsed: number;
    postsGenerated: number;
    improvementsUsed: number;
    analysesRemaining: number;
    postsRemaining: number;
    improvementsRemaining: number;
    hasUsedFreeAnalysis: boolean;
    hasUsedAllFreePosts: boolean;
    hasUsedAllFreeImprovements: boolean;
  }> {
    const monthlyDoc = await this.getFreeTierMonthlyDocRef(userId).get();
    const monthlyData = monthlyDoc.exists ? monthlyDoc.data()! : {};
    const limits = FirestoreDAO.FREE_TIER_LIMITS;

    const analysesUsed: number = monthlyData.analysesUsed || 0;
    const postsGenerated: number = monthlyData.postsGenerated || 0;
    const improvementsUsed: number = monthlyData.improvementsUsed || 0;

    return {
      analysesUsed,
      postsGenerated,
      improvementsUsed,
      analysesRemaining: Math.max(0, limits.MONTHLY_ANALYSES - analysesUsed),
      postsRemaining: Math.max(0, limits.MONTHLY_GENERATED_POSTS - postsGenerated),
      improvementsRemaining: Math.max(0, limits.MONTHLY_IMPROVEMENTS - improvementsUsed),
      hasUsedFreeAnalysis: analysesUsed >= limits.MONTHLY_ANALYSES,
      hasUsedAllFreePosts: postsGenerated >= limits.MONTHLY_GENERATED_POSTS,
      hasUsedAllFreeImprovements: improvementsUsed >= limits.MONTHLY_IMPROVEMENTS,
    };
  }

  /**
   * Check if a free tier user can run an AI analysis this month
   */
  async canUseFreeTierAnalysis(userId: string): Promise<{ allowed: boolean; remaining: number; message?: string }> {
    const isPremium = await this.isPremiumUser(userId);
    if (isPremium) {
      return { allowed: true, remaining: -1 }; // Premium users use their monthly quota
    }

    const usage = await this.getFreeTierUsage(userId);
    if (usage.hasUsedFreeAnalysis) {
      return {
        allowed: false,
        remaining: 0,
        message: `You have used all ${FirestoreDAO.FREE_TIER_LIMITS.MONTHLY_ANALYSES} free AI analyses this month. Upgrade to Premium for more.`,
      };
    }

    return { allowed: true, remaining: usage.analysesRemaining };
  }

  /**
   * Check if a free tier user can generate more posts this month
   */
  async canUseFreeTierContentGeneration(userId: string, requestedCount: number = 1): Promise<{
    allowed: boolean;
    remaining: number;
    message?: string;
  }> {
    const isPremium = await this.isPremiumUser(userId);
    if (isPremium) {
      return { allowed: true, remaining: -1 }; // Premium users use their monthly quota
    }

    const usage = await this.getFreeTierUsage(userId);
    if (usage.postsRemaining < requestedCount) {
      return {
        allowed: false,
        remaining: usage.postsRemaining,
        message: `You have ${usage.postsRemaining} of your ${FirestoreDAO.FREE_TIER_LIMITS.MONTHLY_GENERATED_POSTS} free AI posts remaining this month. Upgrade to Premium for more.`,
      };
    }

    return { allowed: true, remaining: usage.postsRemaining };
  }

  /**
   * Increment free tier analysis usage for the current month
   */
  async incrementFreeTierAnalysis(userId: string): Promise<void> {
    await this.getFreeTierMonthlyDocRef(userId).set({
      analysesUsed: FieldValue.increment(1),
      lastAnalysisAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    logger.info(`[FreeTier] Incremented analysis count for user ${userId}`);
  }

  /**
   * Increment free tier content generation usage for the current month
   */
  async incrementFreeTierContentGeneration(userId: string, count: number = 1): Promise<void> {
    await this.getFreeTierMonthlyDocRef(userId).set({
      postsGenerated: FieldValue.increment(count),
      lastGenerationAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    logger.info(`[FreeTier] Incremented content generation by ${count} for user ${userId}`);
  }

  /**
   * Check if a free tier user can use text improvement (10/month)
   */
  async canUseFreeTierImprovement(userId: string): Promise<{
    allowed: boolean;
    remaining: number;
    message?: string;
  }> {
    const isPremium = await this.isPremiumUser(userId);
    if (isPremium) {
      return { allowed: true, remaining: -1 }; // Premium users have 2000/month (effectively unlimited)
    }

    const usage = await this.getFreeTierUsage(userId);
    if (usage.hasUsedAllFreeImprovements) {
      return {
        allowed: false,
        remaining: 0,
        message: `You have used all ${FirestoreDAO.FREE_TIER_LIMITS.MONTHLY_IMPROVEMENTS} free text improvements this month. Upgrade to Premium for more.`,
      };
    }

    return { allowed: true, remaining: usage.improvementsRemaining };
  }

  /**
   * Atomically reserve a free tier improvement slot using transaction
   * This prevents race conditions where multiple concurrent requests bypass limits
   * Returns the new count after increment, or throws if limit exceeded
   */
  async reserveFreeTierImprovement(userId: string): Promise<{ reserved: boolean; used: number; remaining: number }> {
    const currentMonth = new Date().toISOString().substring(0, 7); // YYYY-MM
    const docRef = this.getFreeTierMonthlyDocRef(userId);
    const limit = FirestoreDAO.FREE_TIER_LIMITS.MONTHLY_IMPROVEMENTS;

    try {
      const result = await this._db.runTransaction(async (transaction) => {
        const doc = await transaction.get(docRef);
        const currentUsed = doc.exists ? (doc.data()?.improvementsUsed || 0) : 0;

        // Check limit within transaction to prevent race condition
        if (currentUsed >= limit) {
          return { reserved: false, used: currentUsed, remaining: 0 };
        }

        const newUsed = currentUsed + 1;
        transaction.set(docRef, {
          month: currentMonth,
          improvementsUsed: newUsed,
          lastImprovementAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });

        return { reserved: true, used: newUsed, remaining: limit - newUsed };
      });

      if (result.reserved) {
        logger.info(`[FreeTier] Reserved improvement slot for user ${userId} (${result.used}/${limit} used)`);
      }
      return result;
    } catch (error) {
      logger.error(`[FreeTier] Failed to reserve improvement for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Release a reserved free tier improvement slot (rollback on AI failure)
   */
  async releaseFreeTierImprovement(userId: string): Promise<void> {
    const currentMonth = new Date().toISOString().substring(0, 7); // YYYY-MM
    const docRef = this._db.collection('users').doc(userId).collection('freeTierUsage').doc(`monthly-${currentMonth}`);

    try {
      await this._db.runTransaction(async (transaction) => {
        const doc = await transaction.get(docRef);
        if (!doc.exists) return;

        const currentUsed = doc.data()?.improvementsUsed || 0;
        if (currentUsed <= 0) return; // Nothing to release

        transaction.update(docRef, {
          improvementsUsed: currentUsed - 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      logger.info(`[FreeTier] Released improvement slot for user ${userId} (rollback)`);
    } catch (error) {
      logger.error(`[FreeTier] Failed to release improvement for user ${userId}:`, error);
      // Don't throw - rollback failure shouldn't break the error flow
    }
  }

  /**
   * Increment free tier improvement usage (monthly tracking)
   * @deprecated Use reserveFreeTierImprovement for atomic check-and-increment
   */
  async incrementFreeTierImprovement(userId: string): Promise<void> {
    const currentMonth = new Date().toISOString().substring(0, 7); // YYYY-MM
    const docRef = this._db.collection('users').doc(userId).collection('freeTierUsage').doc(`monthly-${currentMonth}`);

    await docRef.set({
      month: currentMonth,
      improvementsUsed: FieldValue.increment(1),
      lastImprovementAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    logger.info(`[FreeTier] Incremented monthly improvement count for user ${userId} (${currentMonth})`);
  }

  // ============================================
  // REFERRAL SYSTEM METHODS
  // ============================================

  /**
   * Generate a unique referral code for a user
   */
  async generateReferralCode(userId: string): Promise<string> {
    // Check if user already has a referral code
    const existingCode = await this.getReferralCodeForUser(userId);
    if (existingCode) {
      return existingCode.code;
    }

    // Generate a unique 8-character code
    const code = this.generateUniqueCode();

    await this._db.collection('referralCodes').doc(code).set({
      code,
      referrerId: userId,
      createdAt: FieldValue.serverTimestamp(),
      usageCount: 0,
      isActive: true,
    });

    // Also store reference on user profile for quick lookup
    await this._db.collection('users').doc(userId).set({
      referralCode: code,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    logger.info(`[Referral] Generated referral code ${code} for user ${userId}`);
    return code;
  }

  private generateUniqueCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excluded confusing chars (0,O,1,I)
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  /**
   * Get referral code for a user
   */
  async getReferralCodeForUser(userId: string): Promise<ReferralCode | null> {
    const snapshot = await this._db
      .collection('referralCodes')
      .where('referrerId', '==', userId)
      .where('isActive', '==', true)
      .limit(1)
      .get();

    if (snapshot.empty) return null;

    const data = snapshot.docs[0].data();
    return {
      code: data.code,
      referrerId: data.referrerId,
      createdAt: data.createdAt?.toDate() || new Date(),
      usageCount: data.usageCount || 0,
      isActive: data.isActive,
    };
  }

  /**
   * Validate a referral code and get the referrer
   */
  async validateReferralCode(code: string): Promise<{ valid: boolean; referrerId?: string; message?: string }> {
    const doc = await this._db.collection('referralCodes').doc(code.toUpperCase()).get();

    if (!doc.exists) {
      return { valid: false, message: 'Invalid referral code' };
    }

    const data = doc.data()!;
    if (!data.isActive) {
      return { valid: false, message: 'This referral code is no longer active' };
    }

    return { valid: true, referrerId: data.referrerId };
  }

  /**
   * Record a new referral when someone signs up with a referral code
   * Status starts as 'pending' until first billing cycle completes
   *
   * Safeguards applied:
   * - #3: Duplicate payment method check
   * - #4: Circular referral prevention
   * - #5: Already referred check
   * - #6: Rate limiting
   */
  async recordReferral(
    referrerId: string,
    referredUserId: string,
    referralCode: string,
    plan: 'monthly' | 'annual',
    paymentMethodFingerprint?: string
  ): Promise<string> {
    // Safeguard #4: Check for circular referral
    const circularCheck = await this.checkCircularReferral(referrerId, referredUserId);
    if (circularCheck.isCircular) {
      logger.info(`[Referral] Rejected: Circular referral between ${referrerId} and ${referredUserId}`);
      throw new Error(circularCheck.message || 'Circular referral not allowed');
    }

    // Safeguard #5: Check if user was already referred
    const alreadyReferredCheck = await this.checkAlreadyReferred(referredUserId);
    if (alreadyReferredCheck.alreadyReferred) {
      logger.info(`[Referral] Rejected: User ${referredUserId} was already referred previously`);
      throw new Error('This user has already been referred by someone else');
    }

    // Safeguard #6: Check rate limit for referrer
    const rateLimitCheck = await this.checkReferralRateLimit(referrerId);
    if (rateLimitCheck.rateLimited) {
      logger.info(`[Referral] Rejected: Rate limit exceeded for referrer ${referrerId}`);
      throw new Error(rateLimitCheck.message || 'Too many referrals. Please try again later.');
    }

    // Safeguard #3: Check for duplicate payment method
    if (paymentMethodFingerprint) {
      const duplicateCheck = await this.checkDuplicatePaymentMethod(paymentMethodFingerprint, referrerId);
      if (duplicateCheck.isDuplicate) {
        logger.info(`[Referral] Rejected: Duplicate payment method for referrer ${referrerId}`);
        throw new Error('This payment method has already been used for a referral');
      }
    }

    const rewardType = plan === 'annual' ? 'free_year' : 'free_month';
    const referralRef = this._db.collection('referrals').doc();

    await referralRef.set({
      referrerId,
      referredUserId,
      referralCode,
      referredPlan: plan,
      referredAt: FieldValue.serverTimestamp(),
      rewardCredited: false,
      rewardType,
      stripePaymentMethodFingerprint: paymentMethodFingerprint || null,
      status: 'pending', // Starts pending until first billing cycle completes
    });

    // Increment usage count on the referral code
    await this._db.collection('referralCodes').doc(referralCode).update({
      usageCount: FieldValue.increment(1),
    });

    logger.info(`[Referral] Recorded referral: ${referredUserId} referred by ${referrerId}, plan: ${plan}, status: pending`);
    return referralRef.id;
  }

  /**
   * Check if payment method fingerprint was already used for referrals by this referrer (safeguard #3)
   */
  async checkDuplicatePaymentMethod(fingerprint: string, referrerId: string): Promise<{ isDuplicate: boolean }> {
    const snapshot = await this._db
      .collection('referrals')
      .where('referrerId', '==', referrerId)
      .where('stripePaymentMethodFingerprint', '==', fingerprint)
      .limit(1)
      .get();

    return { isDuplicate: !snapshot.empty };
  }

  /**
   * Check for circular referral (safeguard #4)
   * Prevents A refers B, then B refers A scenarios
   */
  async checkCircularReferral(referrerId: string, referredUserId: string): Promise<{ isCircular: boolean; message?: string }> {
    // Check if the referred user has ever referred the referrer
    const snapshot = await this._db
      .collection('referrals')
      .where('referrerId', '==', referredUserId)
      .where('referredUserId', '==', referrerId)
      .limit(1)
      .get();

    if (!snapshot.empty) {
      logger.info(`[Referral] Circular referral blocked: ${referredUserId} previously referred ${referrerId}`);
      return {
        isCircular: true,
        message: 'Circular referral detected. This user has previously referred you.',
      };
    }

    return { isCircular: false };
  }

  /**
   * Check if user was already referred before (safeguard #5)
   * Each user can only be referred once, ever
   */
  async checkAlreadyReferred(userId: string): Promise<{ alreadyReferred: boolean }> {
    const snapshot = await this._db
      .collection('referrals')
      .where('referredUserId', '==', userId)
      .limit(1)
      .get();

    return { alreadyReferred: !snapshot.empty };
  }

  /**
   * Check for rapid referral abuse (safeguard #6)
   * Limits referrals per referrer within a time window
   */
  async checkReferralRateLimit(referrerId: string): Promise<{ rateLimited: boolean; message?: string }> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const snapshot = await this._db
      .collection('referrals')
      .where('referrerId', '==', referrerId)
      .where('referredAt', '>=', oneHourAgo)
      .get();

    // Max 5 referrals per hour to prevent automated abuse
    if (snapshot.size >= REFERRAL_LIMITS.MAX_REFERRALS_PER_HOUR) {
      logger.info(`[Referral] Rate limit exceeded for referrer ${referrerId}: ${snapshot.size} referrals in last hour`);
      return {
        rateLimited: true,
        message: `Too many referrals. Please wait before referring more users.`,
      };
    }

    return { rateLimited: false };
  }

  /**
   * Mark referral as qualified after first billing cycle completes (safeguard #1)
   * Called from Stripe webhook when invoice.paid event fires
   */
  async markReferralQualified(referredUserId: string): Promise<void> {
    const snapshot = await this._db
      .collection('referrals')
      .where('referredUserId', '==', referredUserId)
      .where('status', '==', 'pending')
      .limit(1)
      .get();

    if (snapshot.empty) {
      logger.info(`[Referral] No pending referral found for user ${referredUserId}`);
      return;
    }

    const referralDoc = snapshot.docs[0];
    const referral = referralDoc.data();

    // Check if referrer can still receive rewards (safeguard #2)
    const canReceiveReward = await this.canReferrerReceiveReward(
      referral.referrerId,
      referral.rewardType === 'free_year' ? 12 : 1
    );

    if (!canReceiveReward.allowed) {
      await referralDoc.ref.update({
        status: 'rejected',
        rejectionReason: canReceiveReward.reason,
        firstBillingCompletedAt: FieldValue.serverTimestamp(),
      });
      logger.info(`[Referral] Referral rejected for ${referral.referrerId}: ${canReceiveReward.reason}`);
      return;
    }

    await referralDoc.ref.update({
      status: 'qualified',
      firstBillingCompletedAt: FieldValue.serverTimestamp(),
    });

    logger.info(`[Referral] Referral qualified: ${referredUserId} -> ${referral.referrerId}`);

    // Process the reward
    await this.processReferralReward(referralDoc.id);
  }

  /**
   * Check if referrer can receive more rewards (safeguard #2: 12 month cap per year)
   */
  async canReferrerReceiveReward(referrerId: string, monthsToAdd: number): Promise<{ allowed: boolean; reason?: string; remaining?: number }> {
    const ledger = await this.getReferralRewardLedger(referrerId);
    const remaining = REFERRAL_LIMITS.MAX_FREE_MONTHS_PER_YEAR - ledger.freeMonthsEarned;

    if (remaining < monthsToAdd) {
      return {
        allowed: false,
        reason: `Annual cap reached. You've earned ${ledger.freeMonthsEarned} free months this year (max ${REFERRAL_LIMITS.MAX_FREE_MONTHS_PER_YEAR}).`,
        remaining,
      };
    }

    return { allowed: true, remaining };
  }

  /**
   * Get or create referral reward ledger for tracking annual caps
   */
  async getReferralRewardLedger(referrerId: string): Promise<ReferralRewardLedger> {
    const currentYear = new Date().getFullYear();
    const yearStart = new Date(currentYear, 0, 1); // Jan 1 of current year

    const docRef = this._db.collection('referralLedgers').doc(`${referrerId}_${currentYear}`);
    const doc = await docRef.get();

    if (!doc.exists) {
      const defaultLedger: ReferralRewardLedger = {
        referrerId,
        yearStart,
        freeMonthsEarned: 0,
        freeMonthsUsed: 0,
        freeMonthsRemaining: 0,
        lastUpdated: new Date(),
      };
      return defaultLedger;
    }

    const data = doc.data()!;
    return {
      referrerId: data.referrerId,
      yearStart: data.yearStart?.toDate() || yearStart,
      freeMonthsEarned: data.freeMonthsEarned || 0,
      freeMonthsUsed: data.freeMonthsUsed || 0,
      freeMonthsRemaining: data.freeMonthsRemaining || 0,
      lastUpdated: data.lastUpdated?.toDate() || new Date(),
    };
  }

  /**
   * Process and credit the referral reward using atomic batch operation
   * This ensures all updates succeed or fail together (safeguard #7)
   */
  async processReferralReward(referralId: string): Promise<void> {
    const referralDoc = await this._db.collection('referrals').doc(referralId).get();
    if (!referralDoc.exists) return;

    const referral = referralDoc.data()!;
    if (referral.status !== 'qualified' || referral.rewardCredited) {
      return;
    }

    const monthsToCredit = referral.rewardType === 'free_year' ? 12 : 1;
    const currentYear = new Date().getFullYear();
    const ledgerRef = this._db.collection('referralLedgers').doc(`${referral.referrerId}_${currentYear}`);
    const userRef = this._db.collection('users').doc(referral.referrerId);

    // Use a batch operation to ensure atomicity
    const batch = this._db.batch();

    // Update ledger
    batch.set(ledgerRef, {
      referrerId: referral.referrerId,
      yearStart: new Date(currentYear, 0, 1),
      freeMonthsEarned: FieldValue.increment(monthsToCredit),
      freeMonthsRemaining: FieldValue.increment(monthsToCredit),
      lastUpdated: FieldValue.serverTimestamp(),
    }, { merge: true });

    // Credit to user's account
    batch.set(userRef, {
      referralCredits: {
        freeMonthsAvailable: FieldValue.increment(monthsToCredit),
        lastCreditedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // Mark referral as rewarded
    batch.update(referralDoc.ref, {
      status: 'rewarded',
      rewardCredited: true,
      rewardCreditedAt: FieldValue.serverTimestamp(),
    });

    // Commit all updates atomically
    await batch.commit();

    logger.info(`[Referral] Credited ${monthsToCredit} free month(s) to ${referral.referrerId} for referral ${referralId}`);
  }

  /**
   * Handle refund or chargeback - revoke referral rewards (safeguard #8)
   * Called when a referred user gets a refund or disputes the charge
   *
   * Safeguards:
   * - Prevents negative credit balance (safeguard #9)
   * - Uses original reward year for ledger updates (safeguard #10)
   */
  async handleReferralRefund(referredUserId: string, eventType: string): Promise<void> {
    // Find the referral for this user
    const snapshot = await this._db
      .collection('referrals')
      .where('referredUserId', '==', referredUserId)
      .where('status', 'in', ['qualified', 'rewarded'])
      .limit(1)
      .get();

    if (snapshot.empty) {
      logger.info(`[Referral] No qualifying referral found for refunded user ${referredUserId}`);
      return;
    }

    const referralDoc = snapshot.docs[0];
    const referral = referralDoc.data();

    // Only revoke if reward was already credited
    if (!referral.rewardCredited) {
      // Just mark as rejected if not yet rewarded
      await referralDoc.ref.update({
        status: 'rejected',
        rejectionReason: `Payment ${eventType === 'charge.dispute.created' ? 'disputed' : 'refunded'}`,
        rejectedAt: FieldValue.serverTimestamp(),
      });
      logger.info(`[Referral] Referral ${referralDoc.id} rejected due to ${eventType}`);
      return;
    }

    const monthsToRevoke = referral.rewardType === 'free_year' ? 12 : 1;

    // Safeguard #10: Use the year when the reward was credited, not current year
    // This prevents cross-year ledger issues (credited in Dec, refund in Jan)
    const rewardCreditedAt = referral.rewardCreditedAt?.toDate?.() || new Date();
    const rewardYear = rewardCreditedAt.getFullYear();

    // Safeguard #9: Get current balances to prevent negative values
    const [userDoc, ledgerDoc] = await Promise.all([
      this._db.collection('users').doc(referral.referrerId).get(),
      this._db.collection('referralLedgers').doc(`${referral.referrerId}_${rewardYear}`).get(),
    ]);

    const currentCredits = userDoc.data()?.referralCredits?.freeMonthsAvailable || 0;
    const ledgerData = ledgerDoc.data();
    const currentLedgerEarned = ledgerData?.freeMonthsEarned || 0;
    const currentLedgerRemaining = ledgerData?.freeMonthsRemaining || 0;

    // Calculate safe deduction amounts (never go below 0)
    const safeCreditsDeduction = Math.min(monthsToRevoke, currentCredits);
    const safeLedgerEarnedDeduction = Math.min(monthsToRevoke, currentLedgerEarned);
    const safeLedgerRemainingDeduction = Math.min(monthsToRevoke, currentLedgerRemaining);

    const batch = this._db.batch();

    // Update ledger with safe deduction
    const ledgerRef = this._db.collection('referralLedgers').doc(`${referral.referrerId}_${rewardYear}`);
    batch.set(ledgerRef, {
      freeMonthsEarned: FieldValue.increment(-safeLedgerEarnedDeduction),
      freeMonthsRemaining: FieldValue.increment(-safeLedgerRemainingDeduction),
      lastUpdated: FieldValue.serverTimestamp(),
      lastRevocationAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // Deduct from user's available credits (never below 0)
    const userRef = this._db.collection('users').doc(referral.referrerId);
    batch.set(userRef, {
      referralCredits: {
        freeMonthsAvailable: FieldValue.increment(-safeCreditsDeduction),
        lastRevokedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // Mark referral as revoked with detailed info
    batch.update(referralDoc.ref, {
      status: 'revoked',
      revokedAt: FieldValue.serverTimestamp(),
      revokeReason: eventType === 'charge.dispute.created' ? 'Payment disputed' : 'Payment refunded',
      monthsRevoked: safeCreditsDeduction,
      originalMonthsAwarded: monthsToRevoke,
    });

    await batch.commit();

    if (safeCreditsDeduction < monthsToRevoke) {
      logger.info(`[Referral] Partial revocation: wanted to revoke ${monthsToRevoke}, but only ${safeCreditsDeduction} available for ${referral.referrerId}`);
    }

    logger.info(`[Referral] Revoked ${safeCreditsDeduction} free month(s) from ${referral.referrerId} (year ${rewardYear}) due to ${eventType}`);
  }

  /**
   * Get referral stats for a user
   */
  async getReferralStats(userId: string): Promise<{
    referralCode: string | null;
    totalReferrals: number;
    pendingReferrals: number;
    qualifiedReferrals: number;
    rewardedReferrals: number;
    freeMonthsEarned: number;
    freeMonthsRemaining: number;
    yearlyCapRemaining: number;
  }> {
    const [codeData, ledger] = await Promise.all([
      this.getReferralCodeForUser(userId),
      this.getReferralRewardLedger(userId),
    ]);

    const referralsSnapshot = await this._db
      .collection('referrals')
      .where('referrerId', '==', userId)
      .get();

    const referrals = referralsSnapshot.docs.map(doc => doc.data());

    // Get available credits from user profile
    const userProfile = await this._db.collection('users').doc(userId).get();
    const userData = userProfile.data();
    const freeMonthsAvailable = userData?.referralCredits?.freeMonthsAvailable || 0;

    return {
      referralCode: codeData?.code || null,
      totalReferrals: referrals.length,
      pendingReferrals: referrals.filter(r => r.status === 'pending').length,
      qualifiedReferrals: referrals.filter(r => r.status === 'qualified').length,
      rewardedReferrals: referrals.filter(r => r.status === 'rewarded').length,
      freeMonthsEarned: ledger.freeMonthsEarned,
      freeMonthsRemaining: freeMonthsAvailable,
      yearlyCapRemaining: REFERRAL_LIMITS.MAX_FREE_MONTHS_PER_YEAR - ledger.freeMonthsEarned,
    };
  }

  /**
   * Get a referrer's referral history, newest first, capped at `limit`.
   * Combines recorded referrals (`referrals` collection) with users who signed up
   * with the code but haven't checked out yet (`users.pendingReferralCode`).
   * Returns raw records — callers must mask them before sending to the client.
   */
  async getReferralHistory(userId: string, limit: number = 50): Promise<ReferralHistoryRecord[]> {
    const [referralsSnapshot, codeData] = await Promise.all([
      this._db
        .collection('referrals')
        .where('referrerId', '==', userId)
        .orderBy('referredAt', 'desc')
        .limit(limit)
        .get(),
      this.getReferralCodeForUser(userId),
    ]);

    const referrals = referralsSnapshot.docs.map(doc => doc.data());
    const referredIds = new Set<string>(referrals.map(r => r.referredUserId));

    const signedUpDocs = codeData
      ? (await this._db
        .collection('users')
        .where('pendingReferralCode', '==', codeData.code)
        .limit(limit)
        .get()).docs.filter(doc => !referredIds.has(doc.id))
      : [];

    const referredUserDocs = await Promise.all(
      referrals.map(r => this._db.collection('users').doc(r.referredUserId).get())
    );

    const toDate = (value: unknown): Date | null => {
      if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
        return (value as { toDate: () => Date }).toDate();
      }
      if (value instanceof Date) return value;
      if (typeof value === 'string' || typeof value === 'number') {
        const parsed = new Date(value);
        return isNaN(parsed.getTime()) ? null : parsed;
      }
      return null;
    };

    const records: ReferralHistoryRecord[] = [
      ...referrals.map((r, i) => {
        const referred = referredUserDocs[i].data();
        return {
          status: r.status,
          date: toDate(r.referredAt),
          rewardType: r.rewardType,
          rewardCredited: r.rewardCredited === true,
          displayName: referred?.displayName,
          email: referred?.email,
        };
      }),
      ...signedUpDocs.map(doc => {
        const data = doc.data();
        return {
          status: 'signed_up',
          date: toDate(data.createdAt),
          displayName: data.displayName,
          email: data.email,
        };
      }),
    ];

    return records
      .sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0))
      .slice(0, limit);
  }

  /**
   * Store referral code used during signup (to be processed after payment)
   */
  async storeReferralCodeForUser(userId: string, referralCode: string): Promise<void> {
    await this._db.collection('users').doc(userId).set({
      pendingReferralCode: referralCode.toUpperCase(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  /**
   * Get pending referral code for a user (used during checkout)
   */
  async getPendingReferralCode(userId: string): Promise<string | null> {
    const doc = await this._db.collection('users').doc(userId).get();
    return doc.data()?.pendingReferralCode || null;
  }

  /**
   * Clear pending referral code after it's been processed
   */
  async clearPendingReferralCode(userId: string): Promise<void> {
    await this._db.collection('users').doc(userId).update({
      pendingReferralCode: FieldValue.delete(),
    });
  }

  // Discovery feature stub methods (TODO: implement when feature is ready)
  async saveSavedSearch(_userId: string, _data: any): Promise<string> {
    throw new Error('Discovery feature not yet implemented');
  }

  async saveDiscoveredPost(_userId: string, _data: any): Promise<string> {
    throw new Error('Discovery feature not yet implemented');
  }

  async getDiscoveredPosts(_userId: string, _options: any): Promise<any[]> {
    return [];
  }

  async getDiscoveredPost(_userId: string, _postId: string): Promise<any | null> {
    return null;
  }

  async updateDiscoveredPostStatus(_userId: string, _postId: string, _status: string): Promise<void> {
    // No-op stub
  }

  async savePendingReply(_userId: string, _data: any): Promise<string> {
    throw new Error('Discovery feature not yet implemented');
  }

  async getPendingReply(_userId: string, _replyId: string): Promise<any | null> {
    return null;
  }

  async updatePendingReply(_userId: string, _replyId: string, _data: any): Promise<void> {
    // No-op stub
  }

  async moveToPostedReply(_userId: string, _replyId: string, _threadsReplyId: string, _permalink: string): Promise<void> {
    // No-op stub
  }

  async getSavedSearches(_userId: string, _accountId?: string): Promise<any[]> {
    return [];
  }

  async deleteSavedSearch(_userId: string, _searchId: string): Promise<void> {
    // No-op stub
  }

  async getPendingReplies(_userId: string, _accountId?: string): Promise<any[]> {
    return [];
  }

  async getPostedReplies(_userId: string, _options: any): Promise<any[]> {
    return [];
  }

  // ============================================
  // BRAND SETS
  // ============================================

  /**
   * Create a new brand set for a user
   */
  async createBrandSet(userId: string, data: {
    name: string;
    description?: string;
    color?: string;
    logoUrl?: string;
  }): Promise<string> {
    const setId = this._db.collection('users').doc(userId).collection('brandSets').doc().id;
    const now = new Date();

    const defaultSlots: BrandSetSlots = {
      threads: null,
      bluesky: null,
      instagram: null,
      facebook: null,
      mastodon: null,
      twitter: null,
      linkedin: null,
    };

    const brandSet: BrandSet = {
      id: setId,
      userId,
      name: data.name,
      description: data.description || null,
      color: data.color || '#6366f1', // Default to indigo
      logoUrl: data.logoUrl || null,
      slots: defaultSlots,
      createdAt: now,
      updatedAt: now,
    };

    await this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .doc(setId)
      .set(brandSet);

    return setId;
  }

  /**
   * Get all brand sets for a user
   */
  async getBrandSets(userId: string): Promise<BrandSet[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .orderBy('createdAt', 'asc')
      .get();

    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        ...data,
        id: doc.id,
        createdAt: data.createdAt?.toDate?.() || data.createdAt,
        updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
      } as BrandSet;
    });
  }

  /**
   * Get a single brand set by ID
   */
  async getBrandSet(userId: string, setId: string): Promise<BrandSet | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .doc(setId)
      .get();

    if (!doc.exists) {
      return null;
    }

    const data = doc.data();
    return {
      ...data,
      id: doc.id,
      createdAt: data?.createdAt?.toDate?.() || data?.createdAt,
      updatedAt: data?.updatedAt?.toDate?.() || data?.updatedAt,
    } as BrandSet;
  }

  /**
   * Update a brand set
   */
  async updateBrandSet(userId: string, setId: string, data: {
    name?: string;
    description?: string;
    color?: string;
    logoUrl?: string;
  }): Promise<void> {
    const updates: Partial<BrandSet> & { updatedAt: Date } = {
      updatedAt: new Date(),
    };

    if (data.name !== undefined) updates.name = data.name;
    if (data.description !== undefined) updates.description = data.description;
    if (data.color !== undefined) updates.color = data.color;
    if (data.logoUrl !== undefined) updates.logoUrl = data.logoUrl;

    await this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .doc(setId)
      .update(updates);
  }

  /**
   * Delete a brand set (also unassigns all accounts)
   * Uses a batch write for atomic operation
   */
  async deleteBrandSet(userId: string, setId: string): Promise<void> {
    const brandSet = await this.getBrandSet(userId, setId);
    if (!brandSet) {
      throw new Error('Brand set not found');
    }

    const batch = this._db.batch();
    const now = new Date();

    // Clear brandSetId from all assigned accounts
    const slots = brandSet.slots || {} as BrandSetSlots;
    for (const [channelType, accountId] of Object.entries(slots)) {
      if (accountId) {
        const collectionName = CHANNEL_COLLECTION_MAP[channelType as BrandSetChannelType];
        if (collectionName) {
          // Facebook pages use composite document ID: {userId}_{pageId}
          const accountDocId = channelType === 'facebook' ? `${userId}_${accountId}` : accountId;
          const accountRef = this._db
            .collection('users')
            .doc(userId)
            .collection(collectionName)
            .doc(accountDocId);
          batch.update(accountRef, {
            brandSetId: FieldValue.delete(),
            updatedAt: now,
          });
        }
      }
    }

    // Delete the brand set document
    const brandSetRef = this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .doc(setId);
    batch.delete(brandSetRef);

    // Commit all changes atomically
    await batch.commit();
  }

  /**
   * Verify that an account exists and belongs to the user
   */
  async verifyAccountOwnership(
    userId: string,
    accountId: string,
    channelType: BrandSetChannelType
  ): Promise<boolean> {
    const collectionName = CHANNEL_COLLECTION_MAP[channelType];
    if (!collectionName) {
      return false;
    }

    // Facebook pages use composite document ID: {userId}_{pageId}
    const docId = channelType === 'facebook' ? `${userId}_${accountId}` : accountId;

    const accountDoc = await this._db
      .collection('users')
      .doc(userId)
      .collection(collectionName)
      .doc(docId)
      .get();

    return accountDoc.exists;
  }

  /**
   * Assign an account to a brand set slot
   * Validates account ownership before assignment
   * Uses a transaction for atomic operation
   */
  async assignAccountToBrandSet(
    userId: string,
    setId: string,
    accountId: string,
    channelType: string
  ): Promise<void> {
    // Validate channel type
    if (!BRAND_SET_CHANNELS.includes(channelType as BrandSetChannelType)) {
      throw new Error(`Invalid channel type: ${channelType}`);
    }
    const slotKey = channelType as BrandSetChannelType;
    const collectionName = CHANNEL_COLLECTION_MAP[slotKey];

    // Verify account ownership BEFORE transaction
    const accountExists = await this.verifyAccountOwnership(userId, accountId, slotKey);
    if (!accountExists) {
      throw new Error(`Account not found or does not belong to this user`);
    }

    const brandSetRef = this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .doc(setId);

    // Facebook pages use composite document ID: {userId}_{pageId}
    const accountDocId = slotKey === 'facebook' ? `${userId}_${accountId}` : accountId;

    const accountRef = this._db
      .collection('users')
      .doc(userId)
      .collection(collectionName)
      .doc(accountDocId);

    await this._db.runTransaction(async (transaction) => {
      const brandSetDoc = await transaction.get(brandSetRef);
      if (!brandSetDoc.exists) {
        throw new Error('Brand set not found');
      }

      const brandSet = brandSetDoc.data() as BrandSet;
      const currentAccountId = brandSet.slots?.[slotKey];

      // Check if slot already has a different account
      if (currentAccountId && currentAccountId !== accountId) {
        throw new Error(`Slot for ${channelType} is already occupied`);
      }

      const now = new Date();

      // Update the brand set slot
      transaction.update(brandSetRef, {
        [`slots.${slotKey}`]: accountId,
        updatedAt: now,
      });

      // Update the account with brandSetId
      transaction.update(accountRef, {
        brandSetId: setId,
        updatedAt: now,
      });
    });
  }

  /**
   * Remove an account from its brand set
   * Uses a batch write for atomic operation
   */
  async removeAccountFromBrandSet(userId: string, accountId: string): Promise<void> {
    const brandSets = await this.getBrandSets(userId);
    const batch = this._db.batch();
    const now = new Date();
    let foundSlot = false;

    for (const brandSet of brandSets) {
      const slots = brandSet.slots || {} as BrandSetSlots;
      for (const [channelType, slotAccountId] of Object.entries(slots)) {
        if (slotAccountId === accountId) {
          // Clear the slot in brand set
          const brandSetRef = this._db
            .collection('users')
            .doc(userId)
            .collection('brandSets')
            .doc(brandSet.id);
          batch.update(brandSetRef, {
            [`slots.${channelType}`]: null,
            updatedAt: now,
          });

          // Also clear brandSetId from the account
          const collectionName = CHANNEL_COLLECTION_MAP[channelType as BrandSetChannelType];
          if (collectionName) {
            // Facebook pages use composite document ID: {userId}_{pageId}
            const accountDocId = channelType === 'facebook' ? `${userId}_${accountId}` : accountId;
            const accountRef = this._db
              .collection('users')
              .doc(userId)
              .collection(collectionName)
              .doc(accountDocId);
            batch.update(accountRef, {
              brandSetId: FieldValue.delete(),
              updatedAt: now,
            });
          }

          foundSlot = true;
          break;
        }
      }
      if (foundSlot) break;
    }

    if (foundSlot) {
      await batch.commit();
    }
  }

  /**
   * Clean up brand set references when an account is deleted
   * This should be called when disconnecting/deleting a social account
   */
  async cleanupBrandSetSlotForDeletedAccount(
    userId: string,
    accountId: string,
    channelType: BrandSetChannelType
  ): Promise<void> {
    const brandSets = await this.getBrandSets(userId);

    for (const brandSet of brandSets) {
      if (brandSet.slots?.[channelType] === accountId) {
        await this._db
          .collection('users')
          .doc(userId)
          .collection('brandSets')
          .doc(brandSet.id)
          .update({
            [`slots.${channelType}`]: null,
            updatedAt: new Date(),
          });
        break;
      }
    }
  }

  /**
   * Get the number of brand sets a user has
   */
  async getBrandSetCount(userId: string): Promise<number> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('brandSets')
      .count()
      .get();

    return snapshot.data().count;
  }

  /**
   * Check if user can create more brand sets
   */
  async canCreateBrandSet(userId: string): Promise<BrandSetLimits> {
    const profile = await this.getUserProfile(userId);
    const currentCount = await this.getBrandSetCount(userId);
    const isAdmin = await this.isAdminUser(userId);

    // Admins can create unlimited brand sets
    if (isAdmin) {
      return {
        allowed: true,
        current: currentCount,
        max: 999,
      };
    }

    // Free users can't have brand sets
    if (!profile?.subscription || profile.subscription.plan !== 'professional') {
      return {
        allowed: false,
        reason: 'Brand sets require a Pro subscription',
        current: currentCount,
        max: 0,
      };
    }

    // Premium users: base 1 + add-ons
    const maxSets = 1 + (profile.subscription.addOnSets || 0);

    if (currentCount >= maxSets) {
      return {
        allowed: false,
        reason: 'You have reached your brand set limit. Purchase additional sets to add more.',
        current: currentCount,
        max: maxSets,
      };
    }

    return {
      allowed: true,
      current: currentCount,
      max: maxSets,
    };
  }

  // ============================================
  // EVERGREEN POST RECYCLING METHODS
  // ============================================

  /**
   * Save an evergreen post to the user's library
   */
  async saveEvergreenPost(userId: string, postData: {
    accountId: string;
    channelType: string;
    sourceType: 'published' | 'manual';
    sourcePostId?: string;
    originalContent: string;
    originalMedia?: Array<{ url: string; type?: string }>;
    qualificationMethod: 'auto_engagement' | 'manual';
    engagementScore?: number;
    engagementMetrics?: {
      likes: number;
      replies: number;
      reposts: number;
      quotes?: number;
      views?: number;
    };
    recyclingConfig: {
      enabled: boolean;
      minIntervalDays: number;
      maxCycles: number;
      cyclesCompleted: number;
      useAIVariations: boolean;
      platforms: string[];
    };
    topics?: string[];
  }): Promise<string> {
    const postRef = this._db.collection('users').doc(userId).collection('evergreenPosts').doc();

    const evergreenData = {
      ...postData,
      userId,
      recyclingHistory: [],
      nextRecycleEligibleAt: new Date(), // Immediately eligible
      lastRecycledAt: null,
      isActive: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await postRef.set(evergreenData);
    logger.info(`[Evergreen] Saved evergreen post ${postRef.id} for user ${userId}`);
    return postRef.id;
  }

  /**
   * Get an evergreen post by ID
   */
  async getEvergreenPost(userId: string, postId: string): Promise<any | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('evergreenPosts')
      .doc(postId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      id: doc.id,
      ...data,
      createdAt: data.createdAt?.toDate?.() || new Date(),
      updatedAt: data.updatedAt?.toDate?.() || new Date(),
      nextRecycleEligibleAt: data.nextRecycleEligibleAt?.toDate?.() || null,
      lastRecycledAt: data.lastRecycledAt?.toDate?.() || null,
      recyclingHistory: (data.recyclingHistory || []).map((h: any) => ({
        ...h,
        recycledAt: h.recycledAt?.toDate?.() || new Date(),
      })),
    };
  }

  /**
   * Get all evergreen posts for a user
   */
  async getEvergreenPosts(userId: string, options: {
    accountId?: string;
    status?: 'active' | 'paused' | 'completed';
    limit?: number;
    offset?: number;
  } = {}): Promise<{ posts: any[]; total: number }> {
    let query: any = this._db
      .collection('users')
      .doc(userId)
      .collection('evergreenPosts')
      .where('isActive', '==', true);

    if (options.accountId) {
      query = query.where('accountId', '==', options.accountId);
    }

    // Get total count first
    const countSnapshot = await query.get();
    const total = countSnapshot.size;

    // Apply ordering and pagination
    query = query.orderBy('createdAt', 'desc');

    if (options.offset) {
      query = query.offset(options.offset);
    }
    if (options.limit) {
      query = query.limit(options.limit);
    }

    const snapshot = await query.get();
    const posts = snapshot.docs.map((doc: any) => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date(),
        nextRecycleEligibleAt: data.nextRecycleEligibleAt?.toDate?.() || null,
        lastRecycledAt: data.lastRecycledAt?.toDate?.() || null,
      };
    });

    // Filter by status in memory (computed field)
    if (options.status) {
      const filteredPosts = posts.filter((p: any) => {
        if (options.status === 'active') {
          return p.recyclingConfig?.enabled === true &&
            (p.recyclingConfig?.maxCycles === 0 || p.recyclingConfig?.cyclesCompleted < p.recyclingConfig?.maxCycles);
        }
        if (options.status === 'paused') {
          return p.recyclingConfig?.enabled === false;
        }
        if (options.status === 'completed') {
          return p.recyclingConfig?.maxCycles > 0 &&
            p.recyclingConfig?.cyclesCompleted >= p.recyclingConfig?.maxCycles;
        }
        return true;
      });
      return { posts: filteredPosts, total: filteredPosts.length };
    }

    return { posts, total };
  }

  /**
   * Update an evergreen post's recycling configuration
   */
  async updateEvergreenPost(userId: string, postId: string, updates: {
    recyclingConfig?: Partial<{
      enabled: boolean;
      minIntervalDays: number;
      maxCycles: number;
      useAIVariations: boolean;
      platforms: string[];
    }>;
    topics?: string[];
    isActive?: boolean;
    originalContent?: string;
  }): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('evergreenPosts')
      .doc(postId);

    const updateData: any = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (updates.recyclingConfig) {
      // Merge with existing recyclingConfig
      const doc = await docRef.get();
      if (doc.exists) {
        const existingConfig = doc.data()?.recyclingConfig || {};
        updateData.recyclingConfig = { ...existingConfig, ...updates.recyclingConfig };
      }
    }

    if (updates.topics !== undefined) {
      updateData.topics = updates.topics;
    }

    if (updates.isActive !== undefined) {
      updateData.isActive = updates.isActive;
    }

    if (updates.originalContent !== undefined) {
      updateData.originalContent = updates.originalContent;
    }

    await docRef.update(updateData);
    logger.info(`[Evergreen] Updated evergreen post ${postId} for user ${userId}`);
  }

  /**
   * Delete (soft delete) an evergreen post
   */
  async deleteEvergreenPost(userId: string, postId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('evergreenPosts')
      .doc(postId)
      .update({
        isActive: false,
        updatedAt: FieldValue.serverTimestamp(),
      });
    logger.info(`[Evergreen] Soft-deleted evergreen post ${postId} for user ${userId}`);
  }

  /**
   * Get evergreen posts eligible for recycling
   * Used by the recycling scheduler
   */
  async getEvergreenPostsForRecycling(now: Date, limit: number = 50): Promise<any[]> {
    const snapshot = await this._db
      .collectionGroup('evergreenPosts')
      .where('isActive', '==', true)
      .where('recyclingConfig.enabled', '==', true)
      .where('nextRecycleEligibleAt', '<=', now)
      .orderBy('nextRecycleEligibleAt', 'asc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => {
      const data = doc.data();
      // Extract userId from doc path
      const pathParts = doc.ref.path.split('/');
      const userId = pathParts[1]; // users/{userId}/evergreenPosts/{postId}
      return {
        id: doc.id,
        ref: doc.ref,
        userId,
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date(),
        nextRecycleEligibleAt: data.nextRecycleEligibleAt?.toDate?.() || null,
        lastRecycledAt: data.lastRecycledAt?.toDate?.() || null,
      };
    });
  }

  /**
   * Record a recycling event for an evergreen post
   */
  async recordRecyclingEvent(userId: string, postId: string, event: {
    scheduledPostId: string;
    variationUsed: string;
    channelType: string;
  }): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('evergreenPosts')
      .doc(postId);

    const doc = await docRef.get();
    if (!doc.exists) {
      throw new Error(`Evergreen post ${postId} not found`);
    }

    const data = doc.data()!;
    const config = data.recyclingConfig || {};
    const minIntervalDays = config.minIntervalDays || 28;

    // Calculate next eligible date
    const nextEligibleAt = new Date();
    nextEligibleAt.setDate(nextEligibleAt.getDate() + minIntervalDays);

    // Check if max cycles reached
    const cyclesCompleted = (config.cyclesCompleted || 0) + 1;
    const maxCycles = config.maxCycles || 0;
    const stillActive = maxCycles === 0 || cyclesCompleted < maxCycles;

    await docRef.update({
      recyclingHistory: FieldValue.arrayUnion({
        recycledAt: new Date(),
        scheduledPostId: event.scheduledPostId,
        variationUsed: event.variationUsed,
        channelType: event.channelType,
      }),
      'recyclingConfig.cyclesCompleted': cyclesCompleted,
      'recyclingConfig.enabled': stillActive,
      lastRecycledAt: FieldValue.serverTimestamp(),
      nextRecycleEligibleAt: stillActive ? nextEligibleAt : null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    logger.info(`[Evergreen] Recorded recycling event for post ${postId} (cycle ${cyclesCompleted}/${maxCycles || '∞'})`);
  }

  /**
   * Get user's recycling settings
   */
  async getRecyclingSettings(userId: string): Promise<any> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('recycling')
      .get();

    if (!doc.exists) {
      // Return default settings
      return {
        enabled: true,
        autoQualifyEnabled: false,
        engagementThreshold: { type: 'percentile', value: 10 },
        defaultMinIntervalDays: 28,
        defaultMaxCycles: 3,
        defaultUseAIVariations: true,
        blacklistedTopics: [],
      };
    }

    const data = doc.data()!;
    return {
      ...data,
      updatedAt: data.updatedAt?.toDate?.() || new Date(),
    };
  }

  /**
   * Update user's recycling settings
   */
  async updateRecyclingSettings(userId: string, settings: {
    enabled?: boolean;
    autoQualifyEnabled?: boolean;
    engagementThreshold?: { type: 'percentile' | 'absolute'; value: number };
    defaultMinIntervalDays?: number;
    defaultMaxCycles?: number;
    defaultUseAIVariations?: boolean;
    blacklistedTopics?: string[];
  }): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('recycling')
      .set({
        ...settings,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

    logger.info(`[Evergreen] Updated recycling settings for user ${userId}`);
  }

  /**
   * Get recycling statistics for a user
   */
  async getRecyclingStats(userId: string): Promise<{
    totalEvergreenPosts: number;
    activeRecycling: number;
    pausedRecycling: number;
    completedRecycling: number;
    totalRecycleEvents: number;
    upcomingRecycles: number;
  }> {
    const { posts, total } = await this.getEvergreenPosts(userId);

    const now = new Date();
    const oneWeekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    let activeRecycling = 0;
    let pausedRecycling = 0;
    let completedRecycling = 0;
    let totalRecycleEvents = 0;
    let upcomingRecycles = 0;

    for (const post of posts) {
      const config = post.recyclingConfig || {};
      const maxCycles = config.maxCycles || 0;
      const cyclesCompleted = config.cyclesCompleted || 0;

      // Count total recycle events
      totalRecycleEvents += post.recyclingHistory?.length || 0;

      // Categorize by status
      if (!config.enabled) {
        pausedRecycling++;
      } else if (maxCycles > 0 && cyclesCompleted >= maxCycles) {
        completedRecycling++;
      } else {
        activeRecycling++;
        // Check if recycling within next week
        if (post.nextRecycleEligibleAt && post.nextRecycleEligibleAt <= oneWeekFromNow) {
          upcomingRecycles++;
        }
      }
    }

    return {
      totalEvergreenPosts: total,
      activeRecycling,
      pausedRecycling,
      completedRecycling,
      totalRecycleEvents,
      upcomingRecycles,
    };
  }

  /**
   * Get the current month key for usage tracking (YYYY-MM format)
   */
  private getCurrentMonthKey(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  /**
   * Get monthly recycle usage for a user
   */
  async getMonthlyRecycleUsage(userId: string): Promise<{
    count: number;
    month: string;
    limit: number;
    remaining: number;
    isPremium: boolean;
  }> {
    const monthKey = this.getCurrentMonthKey();
    const FREE_LIMIT = 5;  // Free users get 5 manual recycles per month

    // Check if user is premium
    const profile = await this.getUserProfile(userId);
    const isPremium = profile?.subscription?.status === 'active';

    // Get usage doc
    const usageDoc = await this._db
      .collection('users')
      .doc(userId)
      .collection('usage')
      .doc('recycling')
      .get();

    const data = usageDoc.data() || {};
    const monthlyData = data[monthKey] || { count: 0 };

    const limit = isPremium ? -1 : FREE_LIMIT;  // -1 = unlimited
    const remaining = isPremium ? -1 : Math.max(0, FREE_LIMIT - monthlyData.count);

    return {
      count: monthlyData.count,
      month: monthKey,
      limit,
      remaining,
      isPremium,
    };
  }

  /**
   * Increment monthly recycle usage and check limit
   * Returns true if recycle is allowed, false if limit exceeded
   */
  async checkAndIncrementRecycleUsage(userId: string): Promise<{
    allowed: boolean;
    usage: {
      count: number;
      limit: number;
      remaining: number;
      isPremium: boolean;
    };
  }> {
    const monthKey = this.getCurrentMonthKey();
    const FREE_LIMIT = 5;

    // Check if user is premium
    const profile = await this.getUserProfile(userId);
    const isPremium = profile?.subscription?.status === 'active';

    // Premium users have unlimited
    if (isPremium) {
      // Still track for analytics
      await this._db
        .collection('users')
        .doc(userId)
        .collection('usage')
        .doc('recycling')
        .set({
          [monthKey]: { count: FieldValue.increment(1) },
          lastUpdated: FieldValue.serverTimestamp(),
        }, { merge: true });

      return {
        allowed: true,
        usage: { count: -1, limit: -1, remaining: -1, isPremium: true },
      };
    }

    // For free users, check limit first
    const usageDoc = await this._db
      .collection('users')
      .doc(userId)
      .collection('usage')
      .doc('recycling')
      .get();

    const data = usageDoc.data() || {};
    const currentCount = data[monthKey]?.count || 0;

    if (currentCount >= FREE_LIMIT) {
      return {
        allowed: false,
        usage: {
          count: currentCount,
          limit: FREE_LIMIT,
          remaining: 0,
          isPremium: false,
        },
      };
    }

    // Increment usage
    await this._db
      .collection('users')
      .doc(userId)
      .collection('usage')
      .doc('recycling')
      .set({
        [monthKey]: { count: FieldValue.increment(1) },
        lastUpdated: FieldValue.serverTimestamp(),
      }, { merge: true });

    return {
      allowed: true,
      usage: {
        count: currentCount + 1,
        limit: FREE_LIMIT,
        remaining: FREE_LIMIT - currentCount - 1,
        isPremium: false,
      },
    };
  }

  /**
   * Check and enforce rate limit for AI variation preview requests
   * Prevents abuse of expensive AI API calls
   * Free users: 10/hour, Premium: 50/hour
   */
  async checkVariationPreviewRateLimit(userId: string): Promise<{
    allowed: boolean;
    limit: number;
    remaining: number;
    retryAfterSeconds?: number;
  }> {
    const FREE_LIMIT = 10;
    const PREMIUM_LIMIT = 50;
    const WINDOW_MS = 60 * 60 * 1000; // 1 hour

    // Check if user is premium
    const profile = await this.getUserProfile(userId);
    const isPremium = profile?.subscription?.status === 'active';
    const limit = isPremium ? PREMIUM_LIMIT : FREE_LIMIT;

    const now = Date.now();
    const windowStart = now - WINDOW_MS;

    // Get current hour's usage
    const usageRef = this._db
      .collection('users')
      .doc(userId)
      .collection('usage')
      .doc('variationPreviews');

    const usageDoc = await usageRef.get();
    const data = usageDoc.data() || {};

    // Filter requests within the time window
    const recentRequests: number[] = (data.requests || []).filter(
      (timestamp: number) => timestamp > windowStart
    );

    if (recentRequests.length >= limit) {
      // Calculate retry after time
      const oldestRequest = Math.min(...recentRequests);
      const retryAfterMs = oldestRequest + WINDOW_MS - now;
      const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);

      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, retryAfterSeconds),
      };
    }

    // Add current request timestamp
    recentRequests.push(now);

    // Update usage (clean old entries while we're at it)
    await usageRef.set({
      requests: recentRequests,
      lastUpdated: FieldValue.serverTimestamp(),
    });

    return {
      allowed: true,
      limit,
      remaining: limit - recentRequests.length,
    };
  }

  // ============================================
  // MEDIA LIBRARY METHODS
  // ============================================

  /**
   * Convert Firestore document data to MediaItem
   */
  private docToMediaItem(data: FirebaseFirestore.DocumentData): MediaItem {
    return {
      id: data.id,
      userId: data.userId,
      url: data.url,
      storagePath: data.storagePath,
      thumbnailUrl: data.thumbnailUrl,
      filename: data.filename,
      contentType: data.contentType,
      size: data.size,
      width: data.width,
      height: data.height,
      folderId: data.folderId,
      tags: data.tags || [],
      description: data.description,
      usedInPosts: data.usedInPosts || [],
      usageCount: data.usageCount || 0,
      lastUsedAt: data.lastUsedAt?.toDate(),
      isEvergreen: data.isEvergreen,
      evergreenCategory: data.evergreenCategory,
      uploadedAt: data.uploadedAt?.toDate() || new Date(),
      updatedAt: data.updatedAt?.toDate() || new Date(),
    };
  }

  /**
   * Convert Firestore document data to MediaFolder
   */
  private docToMediaFolder(data: FirebaseFirestore.DocumentData): MediaFolder {
    return {
      id: data.id,
      userId: data.userId,
      name: data.name,
      parentId: data.parentId,
      color: data.color,
      mediaCount: data.mediaCount || 0,
      createdAt: data.createdAt?.toDate() || new Date(),
      updatedAt: data.updatedAt?.toDate() || new Date(),
    };
  }

  /**
   * Save a new media item to the user's library
   */
  async saveMediaItem(
    userId: string,
    data: Omit<MediaItem, 'id' | 'userId' | 'uploadedAt' | 'updatedAt'>
  ): Promise<string> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .doc();

    // Filter out undefined values (Firestore rejects them)
    const cleanData: Record<string, unknown> = {};
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined) {
        cleanData[key] = value;
      }
    });

    await docRef.set({
      id: docRef.id,
      userId,
      ...cleanData,
      uploadedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }

  /**
   * Get a single media item by ID
   */
  async getMediaItem(userId: string, mediaId: string): Promise<MediaItem | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .doc(mediaId)
      .get();

    if (!doc.exists) return null;

    return this.docToMediaItem(doc.data()!);
  }

  /**
   * Get user's media library with pagination and filtering
   */
  async getUserMediaLibrary(
    userId: string,
    options: {
      limit?: number;
      startAfter?: string; // mediaId for cursor-based pagination
      folderId?: string; // Filter by folder
      tags?: string[]; // Filter by tags (AND logic)
      contentType?: string; // Filter by content type prefix (e.g., 'image/', 'video/')
      sortBy?: 'uploadedAt' | 'lastUsedAt' | 'usageCount' | 'filename';
      sortOrder?: 'asc' | 'desc';
      isEvergreen?: boolean;
    } = {}
  ): Promise<{ items: MediaItem[]; hasMore: boolean }> {
    const {
      limit = 50,
      startAfter,
      folderId,
      tags,
      contentType,
      sortBy = 'uploadedAt',
      sortOrder = 'desc',
      isEvergreen,
    } = options;

    let query: FirebaseFirestore.Query = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary');

    // Apply filters
    if (folderId !== undefined) {
      query = query.where('folderId', '==', folderId || null);
    }

    if (isEvergreen !== undefined) {
      query = query.where('isEvergreen', '==', isEvergreen);
    }

    if (contentType) {
      // For content type prefix filtering (image/*, video/*)
      query = query
        .where('contentType', '>=', contentType)
        .where('contentType', '<', contentType + '\uf8ff');
    }

    // Sorting
    query = query.orderBy(sortBy, sortOrder);

    // Cursor-based pagination
    if (startAfter) {
      const startDoc = await this._db
        .collection('users')
        .doc(userId)
        .collection('mediaLibrary')
        .doc(startAfter)
        .get();
      if (startDoc.exists) {
        query = query.startAfter(startDoc);
      }
    }

    // Fetch one extra to check if there are more
    const snapshot = await query.limit(limit + 1).get();

    const items: MediaItem[] = [];
    snapshot.docs.slice(0, limit).forEach((doc) => {
      items.push(this.docToMediaItem(doc.data()));
    });

    // Filter by tags in memory (Firestore doesn't support array-contains-all)
    let filteredItems = items;
    if (tags && tags.length > 0) {
      filteredItems = items.filter((item) =>
        tags.every((tag) => item.tags.includes(tag))
      );
    }

    return {
      items: filteredItems,
      hasMore: snapshot.docs.length > limit,
    };
  }

  /**
   * Update a media item's metadata
   */
  async updateMediaItem(
    userId: string,
    mediaId: string,
    updates: Partial<Pick<MediaItem, 'folderId' | 'tags' | 'description' | 'isEvergreen' | 'evergreenCategory'>>
  ): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .doc(mediaId);

    // Filter out undefined values (Firestore rejects them)
    const cleanUpdates: Record<string, unknown> = {};
    Object.entries(updates).forEach(([key, value]) => {
      if (value !== undefined) {
        cleanUpdates[key] = value;
      }
    });

    await docRef.update({
      ...cleanUpdates,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  /**
   * Delete a media item from the library
   * Note: Does NOT delete the file from Firebase Storage (caller should handle that)
   */
  async deleteMediaItem(userId: string, mediaId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .doc(mediaId)
      .delete();
  }

  /**
   * Track when media is used in a post
   */
  async trackMediaUsage(
    userId: string,
    mediaId: string,
    postId: string,
    action: 'add' | 'remove'
  ): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .doc(mediaId);

    const doc = await docRef.get();
    if (!doc.exists) return;

    const data = this.docToMediaItem(doc.data()!);
    let usedInPosts = data.usedInPosts || [];

    if (action === 'add' && !usedInPosts.includes(postId)) {
      usedInPosts.push(postId);
    } else if (action === 'remove') {
      usedInPosts = usedInPosts.filter((id) => id !== postId);
    }

    await docRef.update({
      usedInPosts,
      usageCount: usedInPosts.length,
      lastUsedAt: action === 'add' ? FieldValue.serverTimestamp() : data.lastUsedAt,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // ============================================
  // MEDIA FOLDER METHODS
  // ============================================

  /**
   * Create a new media folder
   */
  async createMediaFolder(
    userId: string,
    data: Pick<MediaFolder, 'name' | 'color' | 'parentId'>
  ): Promise<string> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaFolders')
      .doc();

    await docRef.set({
      id: docRef.id,
      userId,
      name: data.name,
      color: data.color,
      parentId: data.parentId,
      mediaCount: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }

  /**
   * Get all folders for a user
   */
  async getUserMediaFolders(userId: string): Promise<MediaFolder[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('mediaFolders')
      .orderBy('name', 'asc')
      .get();

    return snapshot.docs.map((doc) =>
      this.docToMediaFolder(doc.data())
    );
  }

  /**
   * Update a folder
   */
  async updateMediaFolder(
    userId: string,
    folderId: string,
    updates: Partial<Pick<MediaFolder, 'name' | 'color'>>
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('mediaFolders')
      .doc(folderId)
      .update({
        ...updates,
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  /**
   * Delete a folder (moves media to root)
   */
  async deleteMediaFolder(userId: string, folderId: string): Promise<void> {
    const batch = this._db.batch();

    // Move all media in this folder to root (folderId = null)
    const mediaSnapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('mediaLibrary')
      .where('folderId', '==', folderId)
      .get();

    mediaSnapshot.docs.forEach((doc) => {
      batch.update(doc.ref, { folderId: null, updatedAt: FieldValue.serverTimestamp() });
    });

    // Delete the folder
    const folderRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaFolders')
      .doc(folderId);
    batch.delete(folderRef);

    await batch.commit();
  }

  /**
   * Update folder media count (called after adding/removing media)
   */
  async updateFolderMediaCount(
    userId: string,
    folderId: string,
    increment: number
  ): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('mediaFolders')
      .doc(folderId);

    const doc = await docRef.get();
    if (!doc.exists) return;

    const currentCount = (doc.data()?.mediaCount as number) || 0;
    await docRef.update({
      mediaCount: Math.max(0, currentCount + increment),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // ============================================
  // CHANNEL-AGNOSTIC POST RETRIEVAL
  // ============================================

  /**
   * Get posts for any channel type - routes to channel-specific methods
   * Used by predictive analytics for channel-agnostic analysis
   */
  async getPostsForChannel(
    accountId: string,
    channelType: string,
    limit: number = 100
  ): Promise<any[]> {
    switch (channelType) {
      case 'threads':
        return this.getThreadsPosts(accountId, limit);
      case 'bluesky':
        return this.getBlueskyPosts(accountId, limit);
      case 'mastodon':
        return this.getMastodonPosts(accountId, limit);
      default:
        logger.warn(`[getPostsForChannel] Unknown channel type: ${channelType}, returning empty array`);
        return [];
    }
  }

  /**
   * Get published posts that have engagement predictions stored
   * Used for calibrating future predictions based on past accuracy
   */
  async getPublishedPostsWithPredictions(
    userId: string,
    accountId: string,
    limit: number = 20
  ): Promise<Array<{
    id: string;
    channelPostId: string;
    engagementPrediction: EngagementPrediction;
    publishedAt: Date;
  }>> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('accountId', '==', accountId)
      .where('status', '==', 'published')
      .orderBy('publishedAt', 'desc')
      .limit(limit)
      .get();

    // Filter to only posts that have both channelPostId and engagementPrediction
    return snapshot.docs
      .map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          channelPostId: data.channelPostId,
          engagementPrediction: data.engagementPrediction,
          publishedAt: data.publishedAt?.toDate?.() || new Date(data.publishedAt),
        };
      })
      .filter(post => post.channelPostId && post.engagementPrediction);
  }

  /**
   * Cleanup duplicate Mastodon posts for a user/account
   * Keeps the most recent version of each post based on mastodonPostId
   */
  async cleanupDuplicateMastodonPosts(
    userId: string,
    accountId: string
  ): Promise<{ duplicatesRemoved: number; postsChecked: number }> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('mastodonPosts')
      .where('accountId', '==', accountId)
      .orderBy('publishedAt', 'desc')
      .get();

    const seenPostIds = new Set<string>();
    const duplicateRefs: FirebaseFirestore.DocumentReference[] = [];

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const mastodonPostId = data.mastodonPostId;

      // Never delete posts we can't positively identify as duplicates
      if (!mastodonPostId) {
        continue;
      }

      if (seenPostIds.has(mastodonPostId)) {
        // This is a duplicate - mark for deletion
        duplicateRefs.push(doc.ref);
      } else {
        seenPostIds.add(mastodonPostId);
      }
    }

    // Delete duplicates in batches
    if (duplicateRefs.length > 0) {
      const batches: FirebaseFirestore.WriteBatch[] = [];
      let currentBatch = this._db.batch();
      let operationCount = 0;

      for (const ref of duplicateRefs) {
        currentBatch.delete(ref);
        operationCount++;

        if (operationCount === 500) {
          batches.push(currentBatch);
          currentBatch = this._db.batch();
          operationCount = 0;
        }
      }

      if (operationCount > 0) {
        batches.push(currentBatch);
      }

      await Promise.all(batches.map(batch => batch.commit()));
    }

    return {
      duplicatesRemoved: duplicateRefs.length,
      postsChecked: snapshot.docs.length,
    };
  }

  // ============================================
  // TELEGRAM METHODS
  // ============================================

  async addTelegramAccount(
    userId: string,
    botInfo: { id: number; username: string },
    chatInfo: { id: string; title: string; username?: string },
    credentials: { botToken: string },
    options: { isPrimary?: boolean } = {}
  ): Promise<string> {
    // Use 'neg_' prefix for negative channel IDs (channels/groups) to avoid collisions
    // with channels that might start with 'n' (e.g., -100123 becomes neg_100123)
    const accountId = `${userId}_${botInfo.id}_${chatInfo.id.replace(/^-/, 'neg_')}`;

    // Use transaction to prevent race conditions when checking account limits
    // This ensures atomic read-check-write operation
    return await this._db.runTransaction(async (transaction) => {
      // Read all existing accounts within the transaction
      const accountsRef = this._db.collection('users').doc(userId).collection('telegramAccounts');
      const snapshot = await transaction.get(accountsRef);

      const activeAccounts = snapshot.docs
        .map(doc => ({ ...(doc.data() as any), accountId: doc.id }))
        .filter((acc: any) => acc.status !== 'disconnected');

      // Check if this exact account already exists
      const existingAccount = activeAccounts.find(acc => acc.accountId === accountId);
      if (existingAccount) {
        throw new Error('This Telegram bot and channel combination is already connected.');
      }

      // Check plan limits within the transaction
      const isPremium = await this.isPremiumUser(userId);

      if (!isPremium && activeAccounts.length >= 1) {
        throw new Error('Free users are limited to 1 Telegram bot. Upgrade to Premium for more.');
      }
      if (isPremium && activeAccounts.length >= 3) {
        throw new Error('Premium users are limited to 3 Telegram bots.');
      }

      const isFirstAccount = activeAccounts.length === 0;
      const shouldBePrimary = options.isPrimary !== undefined ? options.isPrimary : isFirstAccount;

      // If setting as primary, unset others within the transaction
      if (shouldBePrimary) {
        for (const acc of activeAccounts.filter((a: any) => a.isPrimary)) {
          const ref = this._db.collection('users').doc(userId).collection('telegramAccounts').doc(acc.accountId);
          transaction.update(ref, { isPrimary: false });
        }
      }

      const accountData = {
        accountId,
        userId,
        botId: botInfo.id,
        botUsername: botInfo.username,
        channelId: chatInfo.id,
        channelTitle: chatInfo.title,
        channelUsername: chatInfo.username || null,
        channelType: 'telegram',
        status: 'active',
        isPrimary: shouldBePrimary,
        connectedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      // Set account and token within the transaction
      const accountRef = this._db.collection('users').doc(userId).collection('telegramAccounts').doc(accountId);
      const tokenRef = this._db.collection('users').doc(userId).collection('telegramTokens').doc(accountId);

      transaction.set(accountRef, accountData);
      transaction.set(tokenRef, {
        botToken: encrypt(credentials.botToken),
        createdAt: FieldValue.serverTimestamp(),
      });

      return accountId;
    });
  }

  async getUserTelegramAccounts(userId: string): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('telegramAccounts')
      .get();

    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        ...data,
        accountId: doc.id,
        connectedAt: data.connectedAt?.toDate?.() || new Date(0),
        lastSyncedAt: data.lastSyncedAt?.toDate?.() || null,
        createdAt: data.createdAt?.toDate?.() || new Date(0),
        updatedAt: data.updatedAt?.toDate?.() || new Date(0),
        status: data.status || 'active',
      };
    }).filter(acc => acc.status !== 'disconnected');
  }

  async getTelegramAccount(accountId: string): Promise<any | null> {
    // accountId format: userId_botId_channelId or userId_botId_neg_channelId (for negative IDs)
    // Firebase UIDs don't contain underscores, so first part before '_' is always the userId
    const firstUnderscoreIdx = accountId.indexOf('_');
    if (firstUnderscoreIdx === -1) return null;
    const userId = accountId.substring(0, firstUnderscoreIdx);

    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('telegramAccounts')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;

    const data = doc.data();
    return {
      ...data,
      accountId: doc.id,
      connectedAt: data?.connectedAt?.toDate?.() || new Date(0),
      lastSyncedAt: data?.lastSyncedAt?.toDate?.() || null,
    };
  }

  async getTelegramToken(userId: string, accountId: string): Promise<string | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('telegramTokens')
      .doc(accountId)
      .get();

    if (!doc.exists) return null;
    return readCredential(doc.data()?.botToken) || null;
  }

  async updateTelegramAccountSyncTime(userId: string, accountId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('telegramAccounts')
      .doc(accountId)
      .update({
        lastSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  async removeTelegramAccount(userId: string, accountId: string): Promise<void> {
    const account = await this.getTelegramAccount(accountId);
    if (!account || account.userId !== userId) {
      throw new Error('Account not found or access denied');
    }

    const batch = this._db.batch();

    // Mark as disconnected
    const accountRef = this._db.collection('users').doc(userId).collection('telegramAccounts').doc(accountId);
    batch.update(accountRef, { status: 'disconnected', updatedAt: FieldValue.serverTimestamp() });

    // Delete token
    const tokenRef = this._db.collection('users').doc(userId).collection('telegramTokens').doc(accountId);
    batch.delete(tokenRef);

    await batch.commit();

    // If was primary, reassign
    if (account.isPrimary) {
      const remaining = await this.getUserTelegramAccounts(userId);
      if (remaining.length > 0) {
        await this.setPrimaryTelegramAccount(userId, remaining[0].accountId);
      }
    }
  }

  async setPrimaryTelegramAccount(userId: string, accountId: string): Promise<void> {
    const accounts = await this.getUserTelegramAccounts(userId);
    const batch = this._db.batch();

    for (const acc of accounts) {
      const ref = this._db.collection('users').doc(userId).collection('telegramAccounts').doc(acc.accountId);
      batch.update(ref, {
        isPrimary: acc.accountId === accountId,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();
  }

  // ============================================
  // CONFIG METHODS
  // ============================================

  /**
   * Get a config document by key
   */
  async getConfig(key: string): Promise<Record<string, any> | null> {
    const doc = await this._db.collection('config').doc(key).get();
    if (!doc.exists) return null;
    return doc.data() as Record<string, any>;
  }

  /**
   * Set a config document
   */
  async setConfig(key: string, data: Record<string, any>): Promise<void> {
    await this._db.collection('config').doc(key).set(data, { merge: true });
  }

  // ============================================
  // ADMIN AUDIT LOG METHODS
  // ============================================

  /**
   * Add an admin audit log entry
   */
  async addAdminAuditLog(entry: {
    action: string;
    adminUserId?: string;
    adminEmail?: string;
    targetUserId?: string;
    targetEmail?: string;
    reason?: string;
    sessionId?: string;
    timestamp: Date;
    ipAddress?: string;
    changes?: Record<string, unknown>;
  }): Promise<string> {
    const docRef = await this._db.collection('adminAuditLog').add({
      ...entry,
      createdAt: FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }

  // ============================================
  // BRANDKIT METHODS (Stubs - TODO: Implement)
  // ============================================

  async saveBrandKit(userId: string, brandKit: any): Promise<void> {
    throw new Error('BrandKit support not yet implemented');
  }

  async getBrandKit(userId: string): Promise<any> {
    throw new Error('BrandKit support not yet implemented');
  }

  async deleteBrandKitLogo(userId: string, logoUrl: string): Promise<void> {
    throw new Error('BrandKit support not yet implemented');
  }

  // ============================================
  // ADMIN ANALYTICS METHODS
  // ============================================

  /**
   * Query token usage records for admin analytics with ordering and limit
   */
  async queryTokenUsageForAdmin(options: {
    startDate: Date;
    userId?: string;
    limit?: number;
  }): Promise<Array<{
    id: string;
    timestamp: string;
    [key: string]: any;
  }>> {
    let query: FirebaseFirestore.Query = this._db.collection('tokenUsage')
      .where('timestamp', '>=', options.startDate);
    if (options.userId) {
      query = query.where('userId', '==', options.userId);
    }
    const snapshot = await query.orderBy('timestamp', 'desc').limit(options.limit || 1000).get();
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        timestamp: data.timestamp?.toDate?.()?.toISOString() || new Date().toISOString(),
      };
    });
  }

  /**
   * Query a specific user's token usage subcollection
   */
  async queryUserTokenUsage(userId: string, startDate: Date): Promise<Array<{
    id: string;
    timestamp: string;
    [key: string]: any;
  }>> {
    const snapshot = await this._db.collection('users')
      .doc(userId)
      .collection('tokenUsage')
      .where('timestamp', '>=', startDate)
      .orderBy('timestamp', 'desc')
      .get();
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        timestamp: data.timestamp?.toDate?.()?.toISOString() || new Date().toISOString(),
      };
    });
  }

  /**
   * Get user email by ID
   */
  async getUserEmail(userId: string): Promise<string | null> {
    const doc = await this._db.collection('users').doc(userId).get();
    return doc.exists ? (doc.data()?.email || null) : null;
  }

  /**
   * Query activity metrics across all users for admin analytics
   * Includes userId extracted from document path
   */
  async queryActivityMetricsForAdmin(startDateStr: string, limit: number = 1000): Promise<Array<{
    id: string;
    userId: string;
    [key: string]: any;
  }>> {
    const snapshot = await this._db.collectionGroup('activityMetrics')
      .where('date', '>=', startDateStr)
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => {
      const data = doc.data();
      const userId = doc.ref.parent.parent?.id || 'unknown';
      return {
        id: doc.id,
        userId,
        ...data,
      };
    });
  }

  /**
   * Get user activity metrics for a specific user
   */
  async getUserActivityMetrics(userId: string, limit: number = 30): Promise<any[]> {
    const snapshot = await this._db.collection('users')
      .doc(userId)
      .collection('activityMetrics')
      .orderBy('date', 'desc')
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Query all users with select fields for admin dashboard
   */
  async queryUsersForAdmin(fields: string[]): Promise<any[]> {
    const snapshot = await this._db.collection('users').select(...fields).get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Query accounts across all users by collection name
   */
  async queryAccountsCollectionGroup(collectionName: string, limit: number = 5000): Promise<any[]> {
    const snapshot = await this._db.collectionGroup(collectionName).limit(limit).get();
    return snapshot.docs.map(doc => ({
      id: doc.id,
      userId: doc.ref.parent.parent?.id,
      ...doc.data(),
    }));
  }

  /**
   * Search users by email
   */
  async searchUsersByEmail(email: string): Promise<any[]> {
    const snapshot = await this._db.collection('users')
      .where('email', '==', email.toLowerCase())
      .limit(5)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Get user brand profile settings
   */
  async getUserBrandSettings(userId: string): Promise<any | null> {
    const doc = await this._db.collection('users').doc(userId)
      .collection('settings')
      .doc('brandProfile')
      .get();
    return doc.exists ? doc.data() : null;
  }

  // ============================================
  // CONFIG METHODS
  // ============================================

  /**
   * Get a config document
   */
  async getConfigDoc(configId: string): Promise<any | null> {
    const doc = await this._db.collection('config').doc(configId).get();
    return doc.exists ? doc.data() : null;
  }

  /**
   * Set/update a config document
   */
  async setConfigDoc(configId: string, data: Record<string, unknown>, merge: boolean = true): Promise<void> {
    await this._db.collection('config').doc(configId).set(data, { merge });
  }

  // ============================================
  // IMPERSONATION SESSION METHODS
  // ============================================

  /**
   * Create an impersonation session
   */
  async createImpersonationSession(data: {
    adminUserId: string;
    targetUserId: string;
    reason: string;
    expiresAt: Date;
    active: boolean;
  }): Promise<string> {
    const docRef = await this._db.collection('impersonationSessions').add({
      ...data,
      createdAt: FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }

  /**
   * Get an impersonation session by ID
   */
  async getImpersonationSession(sessionId: string): Promise<any | null> {
    const doc = await this._db.collection('impersonationSessions').doc(sessionId).get();
    if (!doc.exists) return null;
    return { id: doc.id, ...doc.data() };
  }

  /**
   * End an impersonation session
   */
  async endImpersonationSession(sessionId: string): Promise<void> {
    await this._db.collection('impersonationSessions').doc(sessionId).update({
      active: false,
      endedAt: FieldValue.serverTimestamp(),
    });
  }

  /**
   * Get active impersonation sessions for an admin user
   */
  async getActiveImpersonationSessions(adminUserId: string): Promise<Array<{
    id: string;
    targetUserId: string;
    createdAt: Date;
    expiresAt: Date;
  }>> {
    const snapshot = await this._db.collection('impersonationSessions')
      .where('adminUserId', '==', adminUserId)
      .where('active', '==', true)
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get();

    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        targetUserId: data.targetUserId,
        createdAt: data.createdAt?.toDate?.() || data.createdAt,
        expiresAt: data.expiresAt?.toDate?.() || data.expiresAt,
      };
    });
  }

  /**
   * Verify target user exists
   */
  async verifyUserExists(userId: string): Promise<boolean> {
    const doc = await this._db.collection('users').doc(userId).get();
    return doc.exists;
  }

  // ============================================
  // PUBLIC TOOLS METHODS
  // ============================================

  /**
   * Get lead by email
   */
  async getLeadByEmail(email: string): Promise<any | null> {
    const snapshot = await this._db.collection('leads')
      .where('email', '==', email)
      .limit(1)
      .get();
    return snapshot.empty ? null : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
  }

  /**
   * Capture a lead
   */
  async captureLead(data: {
    email: string;
    tool: string;
    capturedAt: Date;
    metadata?: Record<string, unknown>;
  }): Promise<string> {
    const docRef = await this._db.collection('leads').add(data);
    return docRef.id;
  }

  // ============================================
  // FEEDBACK METHODS
  // ============================================

  /**
   * Add feedback
   */
  async addFeedback(data: {
    userId: string;
    type: string;
    content: string;
    metadata?: Record<string, unknown>;
    createdAt: Date;
  }): Promise<string> {
    const docRef = await this._db.collection('feedback').add(data);
    return docRef.id;
  }

  /**
   * Update user document with merge
   */
  async updateUserDocMerge(userId: string, data: Record<string, unknown>): Promise<void> {
    await this._db.collection('users').doc(userId).set(data, { merge: true });
  }

  // ============================================
  // AI ANALYSIS RESULTS METHODS
  // ============================================

  /**
   * Save AI analysis result
   */
  async saveAIAnalysisResult(userId: string, data: Record<string, unknown>): Promise<string> {
    const docRef = await this._db.collection('users').doc(userId).collection('aiAnalysisResults').add(data);
    return docRef.id;
  }

  // ============================================
  // BATCH AND TRANSACTION HELPERS
  // ============================================

  /**
   * Create a Firestore batch
   */
  createBatch() {
    return this._db.batch();
  }

  /**
   * Run a Firestore transaction
   */
  async runTransaction<T>(updateFunction: (transaction: FirebaseFirestore.Transaction) => Promise<T>): Promise<T> {
    return this._db.runTransaction(updateFunction);
  }

  /**
   * Get a document reference
   */
  getDocRef(path: string): FirebaseFirestore.DocumentReference {
    return this._db.doc(path);
  }

  /**
   * Get a collection reference
   */
  getCollectionRef(path: string): FirebaseFirestore.CollectionReference {
    return this._db.collection(path);
  }

  /**
   * Generate a new document ID for a collection path
   */
  generateDocId(collectionPath: string): string {
    return this._db.collection(collectionPath).doc().id;
  }

  /**
   * Update provisioned user status
   */
  async updateProvisionedUserStatus(email: string, status: string, additionalData?: Record<string, unknown>): Promise<void> {
    await this._db.collection('provisionedUsers').doc(email).update({
      status,
      appliedAt: FieldValue.serverTimestamp(),
      ...additionalData,
    });
  }

  // ============================================
  // CLEANUP METHODS
  // ============================================

  /**
   * Get all threads accounts for a user (raw, for cleanup)
   */
  async getThreadsAccountsRaw(userId: string): Promise<any[]> {
    const snapshot = await this._db.collection('users').doc(userId).collection('threadsAccounts').get();
    return snapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
  }

  /**
   * Get token document for an account
   */
  async getTokenDoc(userId: string, accountId: string): Promise<any | null> {
    const doc = await this._db.collection('users').doc(userId).collection('threadsTokens').doc(accountId).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
  }

  /**
   * Delete threads account
   */
  async deleteThreadsAccount(userId: string, accountId: string): Promise<void> {
    await this._db.collection('users').doc(userId).collection('threadsAccounts').doc(accountId).delete();
  }

  /**
   * Get OAuth states from old collection (for migration)
   */
  async getOldOAuthStates(): Promise<any[]> {
    const snapshot = await this._db.collection('oauthStates').get();
    return snapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
  }

  // ============================================
  // FACEBOOK PAGES BATCH METHODS
  // ============================================

  /**
   * Get Facebook pages collection reference
   */
  getFacebookPagesCollection(userId: string): FirebaseFirestore.CollectionReference {
    return this._db.collection('users').doc(userId).collection('facebookPages');
  }

  // ============================================
  // DEBUG METHODS
  // ============================================

  /**
   * Get account document by path (for debugging)
   */
  async getAccountDocByPath(userId: string, collection: string, accountId: string): Promise<any | null> {
    const doc = await this._db.collection('users').doc(userId).collection(collection).doc(accountId).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
  }

  // ============================================
  // SCHEDULER METHODS
  // ============================================

  /**
   * Query due scheduled posts across all users
   * Returns documents with ref for transaction support
   */
  async queryDueScheduledPosts(beforeDate: Date, limit: number = 20): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
    const snapshot = await this._db
      .collectionGroup('scheduledPosts')
      .where('status', '==', 'scheduled')
      .where('scheduledFor', '<=', beforeDate)
      .orderBy('scheduledFor', 'asc')
      .limit(limit)
      .get();
    return snapshot.docs;
  }

  /**
   * Get user's queue settings
   */
  async getUserQueueSettings(userId: string): Promise<{ paused?: boolean } | null> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('queue')
      .get();
    return doc.exists ? (doc.data() as { paused?: boolean }) : null;
  }

  /**
   * Update progress document for a user
   */
  async updateProgressDoc(userId: string, data: Record<string, unknown>): Promise<void> {
    await this._db.collection('progress').doc(userId).set(data, { merge: true });
  }

  /**
   * Query expiring tokens across all users by collection name
   */
  async queryExpiringTokens(
    collectionName: string,
    expiresBeforeDate: Date,
    expiresAfterDate: Date
  ): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
    const snapshot = await this._db
      .collectionGroup(collectionName)
      .where('expiresAt', '<=', expiresBeforeDate)
      .where('expiresAt', '>', expiresAfterDate)
      .get();
    return snapshot.docs;
  }

  /**
   * Update account token expiry date
   */
  async updateAccountTokenExpiry(
    userId: string,
    collectionName: string,
    accountId: string,
    tokenExpiresAt: Date
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection(collectionName)
      .doc(accountId)
      .update({
        tokenExpiresAt,
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  /**
   * Mark account as needing re-authentication
   */
  async markAccountNeedsReauth(
    userId: string,
    collectionName: string,
    accountId: string,
    error: string
  ): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection(collectionName)
      .doc(accountId)
      .update({
        status: 'invalid',
        statusReason: error,
        needsReauth: true,
        updatedAt: FieldValue.serverTimestamp(),
      });
  }

  /**
   * Query recycled posts for a user
   */
  async queryRecycledPosts(userId: string, limit: number = 50): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('recycledPosts')
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
  }

  // ============================================
  // AI USAGE TRACKING METHODS
  // ============================================

  /**
   * Get AI usage document for a user
   */
  async getAiUsageDoc(userId: string, documentId: string): Promise<{ exists: boolean; data?: any }> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('aiUsage')
      .doc(documentId)
      .get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Set AI usage document
   */
  async setAiUsageDoc(userId: string, documentId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('aiUsage')
      .doc(documentId)
      .set(data);
  }

  /**
   * Update AI usage document
   */
  async updateAiUsageDoc(userId: string, documentId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('aiUsage')
      .doc(documentId)
      .update(data);
  }

  /**
   * Run a transaction for atomic AI usage operations (e.g., reserveTextImprovement)
   */
  async runAiUsageTransaction<T>(
    userId: string,
    documentId: string,
    transactionFn: (currentData: any | null) => { shouldUpdate: boolean; updateData?: any; result: T }
  ): Promise<T> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('aiUsage')
      .doc(documentId);

    return this._db.runTransaction(async (transaction) => {
      const doc = await transaction.get(docRef);
      const currentData = doc.exists ? doc.data() : null;

      const { shouldUpdate, updateData, result } = transactionFn(currentData);

      if (shouldUpdate && updateData) {
        transaction.set(docRef, updateData, { merge: true });
      }

      return result;
    });
  }

  /**
   * Add token usage tracking document (admin analytics)
   */
  async addTokenUsageDoc(data: any): Promise<void> {
    await this._db.collection('tokenUsage').add(data);
  }

  /**
   * Add user-specific token usage tracking
   */
  async addUserTokenUsageDoc(userId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('tokenUsage')
      .add(data);
  }

  /**
   * Get activity metrics document for a user on a specific date
   */
  async getActivityMetricsDoc(userId: string, dateId: string): Promise<{ exists: boolean; data?: any }> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('activityMetrics')
      .doc(dateId)
      .get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Set activity metrics document
   */
  async setActivityMetricsDoc(userId: string, dateId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('activityMetrics')
      .doc(dateId)
      .set(data);
  }

  /**
   * Update activity metrics document
   */
  async updateActivityMetricsDoc(userId: string, dateId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('activityMetrics')
      .doc(dateId)
      .update(data);
  }

  /**
   * Add activity log entry
   */
  async addActivityLog(userId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('activityLog')
      .add(data);
  }

  /**
   * Get recent AI analysis results for a user, optionally scoped to a specific account
   */
  async getRecentAiAnalyses(userId: string, since: Date, limit: number = 3, accountId?: string): Promise<any[]> {
    let query = this._db
      .collection('users')
      .doc(userId)
      .collection('aiAnalysisResults')
      .where('createdAt', '>=', since);

    if (accountId) {
      query = query.where('accountId', '==', accountId);
    }

    const snapshot = await query
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Add AI analysis result
   */
  async addAiAnalysisResult(userId: string, data: any): Promise<string> {
    const docRef = await this._db
      .collection('users')
      .doc(userId)
      .collection('aiAnalysisResults')
      .add(data);
    return docRef.id;
  }

  /**
   * Get AI model configuration
   */
  async getAiModelConfig(): Promise<any> {
    return this.getConfigDoc('ai-model');
  }

  // ============================================
  // LINK-IN-BIO METHODS
  // ============================================

  /**
   * Get link-in-bio page by slug (public lookup)
   */
  async getLinkInBioPublicPage(slug: string): Promise<{ exists: boolean; data?: any }> {
    const doc = await this._db.collection('linkInBioPublicPages').doc(slug).get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Set link-in-bio public page
   */
  async setLinkInBioPublicPage(slug: string, data: any): Promise<void> {
    await this._db.collection('linkInBioPublicPages').doc(slug).set(data);
  }

  /**
   * Delete link-in-bio public page
   */
  async deleteLinkInBioPublicPage(slug: string): Promise<void> {
    await this._db.collection('linkInBioPublicPages').doc(slug).delete();
  }

  /**
   * Get user's link-in-bio pages
   */
  async getUserLinkInBioPages(userId: string): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Get a specific link-in-bio page
   */
  async getLinkInBioPage(userId: string, pageId: string): Promise<{ exists: boolean; data?: any; ref?: FirebaseFirestore.DocumentReference }> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId);
    const doc = await docRef.get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined, ref: docRef };
  }

  /**
   * Create a new link-in-bio page
   */
  async createLinkInBioPage(userId: string, pageId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId)
      .set(data);
  }

  /**
   * Update a link-in-bio page
   */
  async updateLinkInBioPage(userId: string, pageId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId)
      .update(data);
  }

  /**
   * Delete a link-in-bio page
   */
  async deleteLinkInBioPage(userId: string, pageId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId)
      .delete();
  }

  /**
   * Generate a new link-in-bio page ID
   */
  generateLinkInBioPageId(userId: string): string {
    return this._db.collection('users').doc(userId).collection('linkInBioPages').doc().id;
  }

  /**
   * Run a link-in-bio slug transaction (for atomic slug reservation)
   */
  async runLinkInBioSlugTransaction<T>(
    transactionFn: (transaction: FirebaseFirestore.Transaction, db: FirebaseFirestore.Firestore) => Promise<T>
  ): Promise<T> {
    return this._db.runTransaction(async (transaction) => {
      return transactionFn(transaction, this._db);
    });
  }

  /**
   * Track link-in-bio page view
   */
  async trackLinkInBioPageView(userId: string, pageId: string): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId);

    await docRef.update({
      'analytics.totalViews': FieldValue.increment(1),
      'analytics.lastViewedAt': FieldValue.serverTimestamp(),
    });
  }

  /**
   * Track link-in-bio link click
   */
  async trackLinkInBioLinkClick(userId: string, pageId: string, linkId: string): Promise<void> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId);

    await docRef.update({
      'analytics.totalClicks': FieldValue.increment(1),
      [`analytics.linkClicks.${linkId}`]: FieldValue.increment(1),
    });
  }

  /**
   * Get user's link-in-bio pages (ordered by createdAt desc)
   */
  async getUserLinkInBioPagesOrdered(userId: string): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .orderBy('createdAt', 'desc')
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  /**
   * Update link-in-bio public page
   */
  async updateLinkInBioPublicPage(slug: string, data: any): Promise<void> {
    await this._db.collection('linkInBioPublicPages').doc(slug).update(data);
  }

  /**
   * Count user's link-in-bio pages
   */
  async countUserLinkInBioPages(userId: string): Promise<number> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .get();
    return snapshot.size;
  }

  /**
   * Get link-in-bio page document reference (for transactions)
   */
  getLinkInBioPageRef(userId: string, pageId: string): FirebaseFirestore.DocumentReference {
    return this._db
      .collection('users')
      .doc(userId)
      .collection('linkInBioPages')
      .doc(pageId);
  }

  /**
   * Get public page document reference (for transactions)
   */
  getPublicPageRef(slug: string): FirebaseFirestore.DocumentReference {
    return this._db.collection('linkInBioPublicPages').doc(slug);
  }

  /**
   * Update link click count atomically using transaction
   */
  async updateLinkClickInTransaction(userId: string, pageId: string, linkId: string): Promise<void> {
    const pageRef = this.getLinkInBioPageRef(userId, pageId);

    await this._db.runTransaction(async (transaction) => {
      const freshPageDoc = await transaction.get(pageRef);
      if (!freshPageDoc.exists) return;

      const freshPageData = freshPageDoc.data();
      const links = (freshPageData?.links || []).map((link: any) => {
        if (link.id === linkId) {
          return { ...link, clicks: (link.clicks || 0) + 1 };
        }
        return link;
      });

      transaction.update(pageRef, {
        links,
        'analytics.totalClicks': FieldValue.increment(1),
      });
    });
  }

  // ============================================
  // SCHEDULED POSTS METHODS
  // ============================================

  /**
   * Get user's scheduled posts
   */
  async getUserScheduledPosts(
    userId: string,
    options?: {
      status?: string;
      orderBy?: string;
      orderDir?: 'asc' | 'desc';
      limit?: number;
    }
  ): Promise<any[]> {
    let query: FirebaseFirestore.Query = this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts');

    if (options?.status) {
      query = query.where('status', '==', options.status);
    }
    if (options?.orderBy) {
      query = query.orderBy(options.orderBy, options.orderDir || 'asc');
    }
    if (options?.limit) {
      query = query.limit(options.limit);
    }

    const snapshot = await query.get();
    return snapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
  }

  /**
   * Count posts currently queued (pending or scheduled) for a user
   */
  async countQueuedScheduledPosts(userId: string): Promise<number> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('status', 'in', ['pending', 'scheduled'])
      .count()
      .get();
    return snapshot.data().count;
  }

  /**
   * Get a specific scheduled post
   */
  async getScheduledPost(userId: string, postId: string): Promise<{ exists: boolean; data?: any; ref?: FirebaseFirestore.DocumentReference }> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .doc(postId);
    const doc = await docRef.get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined, ref: docRef };
  }

  /**
   * Create a scheduled post
   */
  async createScheduledPost(userId: string, postId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .doc(postId)
      .set(data);
  }

  /**
   * Update a scheduled post
   */
  async updateScheduledPost(userId: string, postId: string, data: any): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .doc(postId)
      .update(data);
  }

  /**
   * Delete a scheduled post
   */
  async deleteScheduledPost(userId: string, postId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .doc(postId)
      .delete();
  }

  /**
   * Generate a new scheduled post ID
   */
  generateScheduledPostId(userId: string): string {
    return this._db.collection('users').doc(userId).collection('scheduledPosts').doc().id;
  }

  /**
   * Create multiple scheduled posts in a batch
   */
  async batchCreateScheduledPosts(userId: string, posts: Array<{ id: string; data: any }>): Promise<void> {
    const batch = this._db.batch();

    for (const post of posts) {
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('scheduledPosts')
        .doc(post.id);
      batch.set(docRef, post.data);
    }

    await batch.commit();
  }

  /**
   * Delete multiple scheduled posts in a batch
   */
  async batchDeleteScheduledPosts(userId: string, postIds: string[]): Promise<void> {
    const batch = this._db.batch();

    for (const postId of postIds) {
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('scheduledPosts')
        .doc(postId);
      batch.delete(docRef);
    }

    await batch.commit();
  }

  /**
   * Bulk update multiple scheduled posts
   */
  async batchUpdateScheduledPosts(
    userId: string,
    postIds: string[],
    updateData: Record<string, any>
  ): Promise<{ updatedCount: number; updatedPosts: any[] }> {
    const batch = this._db.batch();
    let updatedCount = 0;
    const updatedPosts: any[] = [];

    for (const postId of postIds) {
      const docRef = this._db
        .collection('users')
        .doc(userId)
        .collection('scheduledPosts')
        .doc(postId);

      const doc = await docRef.get();
      if (doc.exists) {
        batch.update(docRef, updateData);
        updatedCount++;
        updatedPosts.push({ id: postId, ...doc.data(), ...updateData });
      }
    }

    if (updatedCount > 0) {
      await batch.commit();
    }

    return { updatedCount, updatedPosts };
  }

  // ============================================
  // GENERATED POSTS METHODS
  // ============================================

  /**
   * Get a generated post by ID
   */
  async getGeneratedPost(userId: string, postId: string): Promise<{ exists: boolean; data?: any }> {
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('generatedPosts')
      .doc(postId);
    const doc = await docRef.get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Delete a generated post
   */
  async deleteGeneratedPost(userId: string, postId: string): Promise<void> {
    await this._db
      .collection('users')
      .doc(userId)
      .collection('generatedPosts')
      .doc(postId)
      .delete();
  }

  // ============================================
  // QUEUE SETTINGS METHODS
  // ============================================

  /**
   * Set queue pause status
   */
  async setQueuePaused(userId: string, paused: boolean): Promise<void> {
    const data: Record<string, any> = {
      paused,
      updatedAt: new Date(),
    };
    if (paused) {
      data.pausedAt = new Date();
    } else {
      data.resumedAt = new Date();
    }

    await this._db
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('queue')
      .set(data, { merge: true });
  }

  /**
   * Get queue status including pending post count
   */
  async getQueueStatus(userId: string): Promise<{
    paused: boolean;
    pausedAt: Date | null;
    resumedAt: Date | null;
    pendingPostsCount: number;
  }> {
    const settingsDoc = await this._db
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('queue')
      .get();

    const settings = settingsDoc.data();
    const paused = settings?.paused || false;

    // Count pending scheduled posts
    const scheduledSnapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('status', '==', 'scheduled')
      .get();

    return {
      paused,
      pausedAt: settings?.pausedAt?.toDate?.() || null,
      resumedAt: settings?.resumedAt?.toDate?.() || null,
      pendingPostsCount: scheduledSnapshot.size,
    };
  }

  // ============================================
  // RECYCLING SCANNER METHODS
  // ============================================

  /**
   * Check if a recycled post already exists for a given idempotency key
   */
  async getScheduledPostByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<{ exists: boolean; data?: any }> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('recycling.idempotencyKey', '==', idempotencyKey)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return { exists: false };
    }
    return { exists: true, data: { id: snapshot.docs[0].id, ...snapshot.docs[0].data() } };
  }

  // ============================================
  // USER PROVISIONING METHODS
  // ============================================

  /**
   * Get provisioned user document by email
   */
  async getProvisionedUser(email: string): Promise<{ exists: boolean; data?: any }> {
    const doc = await this._db.collection('provisionedUsers').doc(email).get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Update provisioned user document
   */
  async updateProvisionedUser(email: string, data: any): Promise<void> {
    await this._db.collection('provisionedUsers').doc(email).update(data);
  }

  /**
   * Create user document
   */
  async createUserDoc(userId: string, data: any): Promise<void> {
    await this._db.collection('users').doc(userId).set(data);
  }

  /**
   * Update user document
   */
  async updateUserDoc(userId: string, data: any): Promise<void> {
    await this._db.collection('users').doc(userId).update(data);
  }

  /**
   * Query users by email
   */
  async queryUsersByEmailExact(email: string): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .where('email', '==', email)
      .limit(1)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  // ============================================
  // RECYCLING SCANNER METHODS
  // ============================================

  /**
   * Get user's queue settings
   */
  async getQueueSettingsDoc(userId: string): Promise<{ exists: boolean; data?: any }> {
    const doc = await this._db
      .collection('users')
      .doc(userId)
      .collection('queueSettings')
      .doc('settings')
      .get();
    return { exists: doc.exists, data: doc.exists ? doc.data() : undefined };
  }

  /**
   * Check if a scheduled post exists by evergreen post ID
   */
  async getScheduledPostByEvergreenId(userId: string, evergreenPostId: string): Promise<{ exists: boolean; data?: any }> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('evergreenPostId', '==', evergreenPostId)
      .where('status', '==', 'scheduled')
      .limit(1)
      .get();

    if (snapshot.empty) {
      return { exists: false };
    }
    return { exists: true, data: { id: snapshot.docs[0].id, ...snapshot.docs[0].data() } };
  }

  /**
   * Add recycled post to user's collection
   */
  async addRecycledPost(userId: string, data: any): Promise<string> {
    const docRef = await this._db
      .collection('users')
      .doc(userId)
      .collection('recycledPosts')
      .add(data);
    return docRef.id;
  }

  /**
   * Track published post (for activity metrics)
   */
  async trackPublishedPostActivity(userId: string): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const docRef = this._db
      .collection('users')
      .doc(userId)
      .collection('activityMetrics')
      .doc(today);

    const doc = await docRef.get();
    if (doc.exists) {
      await docRef.update({
        'activities.posts_published': FieldValue.increment(1),
        totalActivities: FieldValue.increment(1),
        lastActivity: FieldValue.serverTimestamp(),
      });
    } else {
      await docRef.set({
        userId,
        date: today,
        activities: { posts_published: 1 },
        totalActivities: 1,
        lastActivity: new Date(),
        createdAt: new Date(),
      });
    }
  }

  // ============================================
  // CONTENT QUERY METHODS (for AI analysis)
  // ============================================

  /**
   * Query scheduled posts by account and date
   */
  async queryScheduledPostsByAccount(
    userId: string,
    accountId: string,
    since: Date,
    limit: number = 40
  ): Promise<Array<{ id: string; ref: FirebaseFirestore.DocumentReference; data: any }>> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('scheduledPosts')
      .where('accountId', '==', accountId)
      .where('createdAt', '>=', since)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ref: doc.ref,
      data: doc.data(),
    }));
  }

  /**
   * Query generated posts by account and date
   */
  async queryGeneratedPostsByAccount(
    userId: string,
    accountId: string,
    since: Date,
    limit: number = 40
  ): Promise<Array<{ id: string; ref: FirebaseFirestore.DocumentReference; data: any }>> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('generatedPosts')
      .where('accountId', '==', accountId)
      .where('generatedAt', '>=', since)
      .orderBy('generatedAt', 'desc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ref: doc.ref,
      data: doc.data(),
    }));
  }

  /**
   * Query threads posts by account and date
   */
  async queryThreadsPostsByAccount(
    userId: string,
    accountId: string,
    since: Date,
    limit: number = 30
  ): Promise<Array<{ id: string; ref: FirebaseFirestore.DocumentReference; data: any }>> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('threadsPosts')
      .where('accountId', '==', accountId)
      .where('publishedAt', '>=', since)
      .orderBy('publishedAt', 'desc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ref: doc.ref,
      data: doc.data(),
    }));
  }

  /**
   * Get AI analysis history for a user
   */
  async getAiAnalysisHistory(userId: string, limit: number = 10): Promise<any[]> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('aiAnalysisResults')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));
  }

  /**
   * Get the most recent AI analysis for a specific account
   */
  /**
   * Newest saved result for the account that contains an analysis.
   * Posts-only runs save results with analysis: null, so those are skipped.
   */
  async getLatestAiAnalysisByAccount(userId: string, accountId: string): Promise<any | null> {
    const snapshot = await this._db
      .collection('users')
      .doc(userId)
      .collection('aiAnalysisResults')
      .where('accountId', '==', accountId)
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get();

    const doc = snapshot.docs.find((d) => {
      const analysis = d.data().analysis;
      return analysis && Object.keys(analysis).length > 0;
    });
    return doc ? { id: doc.id, ...doc.data() } : null;
  }
}

// Bluesky Account interface for typing
export interface BlueskyAccount {
  userId: string;
  blueskyDid: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  channelType: 'bluesky';
  createdAt: Date;
  updatedAt: Date;
}

// Instagram Account interface for typing
export interface InstagramAccount {
  userId: string;
  instagramUserId: string;
  username: string;
  name?: string;
  profilePictureUrl?: string;
  accountType: 'BUSINESS' | 'MEDIA_CREATOR' | string;
  pageId?: string; // Facebook Page ID (for token refresh)
  pageName?: string; // Facebook Page name (for display)
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  tokenExpiresAt?: Date;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  channelType: 'instagram';
  createdAt: Date;
  updatedAt: Date;
}

// Facebook Page interface
export interface FacebookPage {
  userId: string;
  pageId: string;
  name: string;
  accessToken: string;
  category?: string;
  pictureUrl?: string;
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  channelType: 'facebook';
  createdAt: Date;
  updatedAt: Date;
}

// Facebook User Token interface
export interface FacebookUserToken {
  userId: string;
  facebookUserId: string;
  name: string;
  email?: string;
  accessToken: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================
// MASTODON INTERFACES
// ============================================

export interface MastodonAccount {
  userId: string;
  mastodonUserId: string;
  handle: string;  // username@instance
  displayName: string;
  avatarUrl?: string;
  instance: string;
  status: 'active' | 'invalid' | 'disconnected';
  isPrimary: boolean;
  connectedAt: Date;
  lastSyncedAt?: Date;
  followersCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================
// MEDIA LIBRARY INTERFACES
// ============================================

export interface MediaItem {
  id: string;
  userId: string;
  url: string;                   // Firebase Storage download URL
  storagePath: string;           // Full path: threads-media/{userId}/{timestamp}_{filename}
  thumbnailUrl?: string;         // Optional thumbnail for faster loading
  filename: string;              // Original filename
  contentType: string;           // MIME type (image/jpeg, image/png, etc.)
  size: number;                  // File size in bytes
  width?: number;                // Image dimensions
  height?: number;
  folderId?: string;             // Optional folder reference
  tags: string[];                // User-defined tags for filtering
  description?: string;          // Optional alt text / description
  usedInPosts: string[];         // Array of post IDs that use this media
  usageCount: number;            // Quick count for sorting
  lastUsedAt?: Date;             // For "recently used" sorting
  isEvergreen?: boolean;         // Mark as reusable content (future)
  evergreenCategory?: string;    // Category for evergreen content (future)
  uploadedAt: Date;
  updatedAt: Date;
}

export interface MediaFolder {
  id: string;
  userId: string;
  name: string;
  parentId?: string;             // For nested folders (optional)
  color?: string;                // Folder color for visual organization
  mediaCount: number;            // Cached count of items
  createdAt: Date;
  updatedAt: Date;
}

// ============================================
// REFERRAL SYSTEM INTERFACES
// ============================================

export interface ReferralCode {
  code: string;
  referrerId: string;
  createdAt: Date;
  usageCount: number;
  isActive: boolean;
}

export interface Referral {
  id: string;
  referrerId: string;           // User who referred
  referredUserId: string;       // User who was referred
  referralCode: string;         // Code used
  referredPlan: 'monthly' | 'annual';  // What plan referred user signed up for
  referredAt: Date;             // When they signed up
  firstBillingCompletedAt?: Date;  // When first billing cycle completed (safeguard #1)
  rewardCredited: boolean;      // Whether referrer got their reward
  rewardCreditedAt?: Date;      // When reward was credited
  rewardType: 'free_month' | 'free_year';  // What reward referrer gets
  stripePaymentMethodFingerprint?: string;  // For unique payment validation (safeguard #3)
  status: 'pending' | 'qualified' | 'rewarded' | 'rejected' | 'revoked';
  revokedAt?: Date;
  revokeReason?: string;
}

export interface ReferralRewardLedger {
  referrerId: string;
  yearStart: Date;              // Start of the year period
  freeMonthsEarned: number;     // Total free months earned this year
  freeMonthsUsed: number;       // Free months already applied
  freeMonthsRemaining: number;  // Available to use
  lastUpdated: Date;
}

// Referral system constants
export const REFERRAL_LIMITS = {
  MAX_FREE_MONTHS_PER_YEAR: 12,  // Cap at 12 free months per referrer per year
  BILLING_CYCLES_REQUIRED: 1,    // Referred user must complete 1 billing cycle
  MAX_REFERRALS_PER_HOUR: 5,     // Rate limit: max referrals per hour per referrer (safeguard #6)
  REFERRAL_COOLDOWN_DAYS: 0,     // Days before same user can be referred again (0 = never)
};
