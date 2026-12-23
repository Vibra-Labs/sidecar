import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { PostingTimeAnalyticsService } from '../services/postingTimeAnalytics';
import { standardRateLimit } from '../middleware/rateLimiter';
import logger from '../utils/logger';

// Valid channel types - used for validation
const VALID_CHANNEL_TYPES = ['threads', 'bluesky', 'facebook', 'instagram', 'telegram', 'mastodon'] as const;
type ChannelType = typeof VALID_CHANNEL_TYPES[number];

// Generic account interface for analytics
interface AnalyticsAccount {
  userId: string;
  followersCount?: number;
  lastSyncedAt?: Date;
  channelType: ChannelType;
}

/**
 * Validate channel type parameter
 * @returns validated channel type or null if invalid/not provided
 */
function validateChannelType(channelType: unknown): ChannelType | null {
  if (!channelType || typeof channelType !== 'string') {
    return null;
  }
  if (VALID_CHANNEL_TYPES.includes(channelType as ChannelType)) {
    return channelType as ChannelType;
  }
  return null;
}

/**
 * Safely extract pageId from Facebook accountId format
 * Facebook accountId format is {userId}_{pageId}
 * @returns pageId or null if invalid format
 */
function extractFacebookPageId(accountId: string): string | null {
  if (!accountId || typeof accountId !== 'string') {
    return null;
  }
  if (accountId.includes('_')) {
    const parts = accountId.split('_');
    const pageId = parts[parts.length - 1];
    // Ensure we got a valid pageId (not empty string)
    return pageId && pageId.length > 0 ? pageId : null;
  }
  // If no underscore, assume the whole thing is the pageId
  return accountId.length > 0 ? accountId : null;
}

export function createAnalyticsRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const postingTimeAnalytics = new PostingTimeAnalyticsService(dao);

  /**
   * Helper to get account by ID supporting multiple channel types
   * Tries to find the account in Threads, Bluesky, or Facebook collections
   */
  async function getAccountByIdMultiChannel(
    userId: string,
    accountId: string,
    channelType?: ChannelType | null
  ): Promise<AnalyticsAccount | null> {
    // If channel type is specified, only look in that collection
    if (channelType === 'facebook') {
      const pageId = extractFacebookPageId(accountId);
      if (!pageId) {
        return null;
      }
      const page = await dao.getFacebookPage(userId, pageId);
      if (page && page.userId === userId) {
        return {
          userId: page.userId,
          followersCount: page.followersCount,
          lastSyncedAt: page.lastSyncedAt,
          channelType: 'facebook'
        };
      }
      return null;
    }

    if (channelType === 'bluesky') {
      const account = await dao.getBlueskyAccount(accountId);
      if (account && account.userId === userId) {
        return {
          userId: account.userId,
          followersCount: account.followersCount,
          lastSyncedAt: account.lastSyncedAt,
          channelType: 'bluesky'
        };
      }
      return null;
    }

    if (channelType === 'threads') {
      const account = await dao.getThreadsAccount(accountId);
      if (account && account.userId === userId) {
        return {
          userId: account.userId,
          followersCount: account.followersCount,
          lastSyncedAt: account.lastSyncedAt,
          channelType: 'threads'
        };
      }
      return null;
    }

    if (channelType === 'instagram') {
      const account = await dao.getInstagramAccount(accountId);
      if (account && account.userId === userId) {
        return {
          userId: account.userId,
          followersCount: account.followersCount,
          lastSyncedAt: account.lastSyncedAt,
          channelType: 'instagram'
        };
      }
      return null;
    }

    if (channelType === 'telegram') {
      const account = await dao.getTelegramAccount(accountId);
      if (account && account.userId === userId) {
        return {
          userId: account.userId,
          followersCount: 0, // Telegram Bot API doesn't provide follower counts
          lastSyncedAt: account.lastSyncedAt,
          channelType: 'telegram'
        };
      }
      return null;
    }

    if (channelType === 'mastodon') {
      const account = await dao.getMastodonAccount(accountId);
      if (account && account.userId === userId) {
        return {
          userId: account.userId,
          followersCount: account.followersCount || 0,
          lastSyncedAt: account.lastSyncedAt,
          channelType: 'mastodon'
        };
      }
      return null;
    }

    // No channel type specified - try all in order
    // Try Threads first (most common)
    const threadsAccount = await dao.getThreadsAccount(accountId);
    if (threadsAccount && threadsAccount.userId === userId) {
      return {
        userId: threadsAccount.userId,
        followersCount: threadsAccount.followersCount,
        lastSyncedAt: threadsAccount.lastSyncedAt,
        channelType: 'threads'
      };
    }

    // Try Bluesky
    const blueskyAccount = await dao.getBlueskyAccount(accountId);
    if (blueskyAccount && blueskyAccount.userId === userId) {
      return {
        userId: blueskyAccount.userId,
        followersCount: blueskyAccount.followersCount,
        lastSyncedAt: blueskyAccount.lastSyncedAt,
        channelType: 'bluesky'
      };
    }

    // Try Facebook (accountId might be pageId)
    const pageId = extractFacebookPageId(accountId);
    if (pageId) {
      const facebookPage = await dao.getFacebookPage(userId, pageId);
      if (facebookPage && facebookPage.userId === userId) {
        return {
          userId: facebookPage.userId,
          followersCount: facebookPage.followersCount,
          lastSyncedAt: facebookPage.lastSyncedAt,
          channelType: 'facebook'
        };
      }
    }

    // Try Instagram
    const instagramAccount = await dao.getInstagramAccount(accountId);
    if (instagramAccount && instagramAccount.userId === userId) {
      return {
        userId: instagramAccount.userId,
        followersCount: instagramAccount.followersCount,
        lastSyncedAt: instagramAccount.lastSyncedAt,
        channelType: 'instagram'
      };
    }

    // Try Telegram
    const telegramAccount = await dao.getTelegramAccount(accountId);
    if (telegramAccount && telegramAccount.userId === userId) {
      return {
        userId: telegramAccount.userId,
        followersCount: 0, // Telegram Bot API doesn't provide follower counts
        lastSyncedAt: telegramAccount.lastSyncedAt,
        channelType: 'telegram'
      };
    }

    // Try Mastodon
    const mastodonAccount = await dao.getMastodonAccount(accountId);
    if (mastodonAccount && mastodonAccount.userId === userId) {
      return {
        userId: mastodonAccount.userId,
        followersCount: mastodonAccount.followersCount || 0,
        lastSyncedAt: mastodonAccount.lastSyncedAt,
        channelType: 'mastodon'
      };
    }

    return null;
  }

  // POST /analytics/posting-times - Analyze best posting times for an account
  router.post('/posting-times', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, minPostsRequired, daysBack } = req.body;

      logger.info('POST /analytics/posting-times called:', {
        userId: userId,
        accountId,
        minPostsRequired,
        daysBack
      });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Verify account belongs to user - check all platforms
      let accountFound = false;
      let accountOwned = false;

      const threadsAccount = await dao.getThreadsAccount(accountId);
      if (threadsAccount) {
        accountFound = true;
        accountOwned = threadsAccount.userId === userId;
      }

      if (!accountFound) {
        const blueskyAccount = await dao.getBlueskyAccount(accountId);
        if (blueskyAccount) {
          accountFound = true;
          accountOwned = blueskyAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const telegramAccount = await dao.getTelegramAccount(accountId);
        if (telegramAccount) {
          accountFound = true;
          accountOwned = telegramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const instagramAccount = await dao.getInstagramAccount(accountId);
        if (instagramAccount) {
          accountFound = true;
          accountOwned = instagramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const mastodonAccount = await dao.getMastodonAccount(accountId);
        if (mastodonAccount) {
          accountFound = true;
          accountOwned = mastodonAccount.userId === userId;
        }
      }

      if (!accountFound || !accountOwned) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      try {
        const analysis = await postingTimeAnalytics.analyzeBestPostingTimes(accountId, {
          minPostsRequired: minPostsRequired || 5,
          daysBack: daysBack || 90
        });

        logger.info(`Analysis completed for account ${accountId}: ${analysis.totalPosts} posts analyzed`);

        res.json({
          success: true,
          accountId,
          analysis,
          bestTimes: analysis
        });

      } catch (analysisError: any) {
        logger.warn('Analysis failed, returning minimal response:', analysisError.message);
        
        // Return a response indicating insufficient data
        res.status(200).json({
          success: false,
          accountId,
          error: analysisError.message,
          bestTimes: {
            hourly: {},
            daily: {},
            totalPosts: 0,
            confidence: 'low',
            lastAnalyzed: new Date().toISOString()
          }
        });
      }

    } catch (error) {
      logger.error('Error in posting times analysis:', error);
      res.status(500).json({ 
        code: 'ANALYSIS_FAILED', 
        message: 'Failed to analyze posting times' 
      });
    }
  });

  // GET /analytics/posting-recommendations/:accountId - Get posting time recommendations
  router.get('/posting-recommendations/:accountId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;
      const { count = '5' } = req.query;

      logger.info('GET /analytics/posting-recommendations called:', {
        userId: userId,
        accountId,
        count
      });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Verify account belongs to user - check all platforms
      let accountFound = false;
      let accountOwned = false;

      const threadsAccount = await dao.getThreadsAccount(accountId);
      if (threadsAccount) {
        accountFound = true;
        accountOwned = threadsAccount.userId === userId;
      }

      if (!accountFound) {
        const blueskyAccount = await dao.getBlueskyAccount(accountId);
        if (blueskyAccount) {
          accountFound = true;
          accountOwned = blueskyAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const telegramAccount = await dao.getTelegramAccount(accountId);
        if (telegramAccount) {
          accountFound = true;
          accountOwned = telegramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const instagramAccount = await dao.getInstagramAccount(accountId);
        if (instagramAccount) {
          accountFound = true;
          accountOwned = instagramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const mastodonAccount = await dao.getMastodonAccount(accountId);
        if (mastodonAccount) {
          accountFound = true;
          accountOwned = mastodonAccount.userId === userId;
        }
      }

      if (!accountFound || !accountOwned) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const recommendations = await postingTimeAnalytics.getPostingRecommendations(
        accountId, 
        parseInt(count as string) || 5
      );

      logger.info(`Generated ${recommendations.recommendations.length} recommendations for account ${accountId}`);

      res.json({
        success: true,
        accountId,
        ...recommendations
      });

    } catch (error) {
      logger.error('Error getting posting recommendations:', error);
      res.status(500).json({ 
        code: 'RECOMMENDATIONS_FAILED', 
        message: 'Failed to get posting recommendations' 
      });
    }
  });

  // GET /analytics/posts/:userId - Get post analytics for a user
  router.get('/posts/:userId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const effectiveUserId = authReq.effectiveUserId || authReq.user.uid;
      const { userId } = req.params;

      // Users can only access their own analytics
      if (userId !== effectiveUserId) {
        res.status(403).json({
          code: 'UNAUTHORIZED',
          message: 'Can only access your own analytics'
        });
        return;
      }

      // Parse optional time range from query params
      const { startDate, endDate } = req.query;
      let timeRange;

      if (startDate && endDate) {
        timeRange = {
          start: new Date(startDate as string),
          end: new Date(endDate as string)
        };
      }

      const analytics = await dao.getPostAnalytics(userId, timeRange);

      res.json({
        success: true,
        data: analytics
      });
    } catch (error) {
      logger.error('Error getting post analytics:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get post analytics'
      });
    }
  });

  // GET /analytics/followers/history - Get follower history for an account
  router.get('/followers/history', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, days = '30', channelType } = req.query;

      logger.info('GET /analytics/followers/history called:', {
        userId,
        accountId,
        channelType,
        days
      });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Validate channelType if provided
      const validatedChannelType = validateChannelType(channelType);
      if (channelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`
        });
        return;
      }

      // Verify account belongs to user (supports threads, bluesky, facebook)
      const account = await getAccountByIdMultiChannel(userId, accountId as string, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      // Get follower snapshots from Firestore
      const daysNum = parseInt(days as string);
      if (isNaN(daysNum) || daysNum < 1 || daysNum > 365) {
        res.status(400).json({
          code: 'INVALID_DAYS_PARAMETER',
          message: 'days must be between 1 and 365'
        });
        return;
      }

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysNum);

      const snapshots = await dao.getFollowerSnapshots(accountId as string, cutoffDate);

      // Check if follower count has ever been synced
      const hasFollowerCount = account.followersCount !== undefined && account.followersCount !== null;
      const currentCount = account.followersCount || 0;

      logger.info(`[Follower History] Account ${accountId}:`, {
        hasFollowersCount: hasFollowerCount,
        followersCountValue: account.followersCount,
        currentCount,
        snapshotsFound: snapshots.length,
        lastSyncedAt: account.lastSyncedAt
      });

      // If follower count has never been synced, return special response
      if (!hasFollowerCount && snapshots.length === 0) {
        logger.info(`[Follower History] No follower data available for account ${accountId}`);
        res.json({
          success: false,
          error: 'FOLLOWER_COUNT_NOT_AVAILABLE',
          message: 'Follower count has not been synced yet. Please sync your account to enable follower tracking.',
          current: 0,
          history: [],
          change: 0,
          percentChange: 0,
          needsSync: true
        });
        return;
      }

      // Growth = current - oldest snapshot in the window (ISO dates sort lexicographically)
      const oldestSnapshot: { date: string; count: number } | undefined = snapshots.reduce<{ date: string; count: number } | undefined>(
        (oldest, snap) => (!oldest || snap.date < oldest.date ? snap : oldest),
        undefined
      );
      const previousCount = oldestSnapshot ? oldestSnapshot.count : currentCount;
      const change = currentCount - previousCount;
      const percentChange = previousCount > 0
        ? parseFloat(((change / previousCount) * 100).toFixed(1))
        : 0;

      logger.info(`Returning ${snapshots.length} follower snapshots for account ${accountId}`);

      res.json({
        success: true,
        current: currentCount,
        history: snapshots,
        change,
        percentChange,
        hasData: hasFollowerCount || snapshots.length > 0
      });

    } catch (error) {
      logger.error('Error getting follower history:', error);
      res.status(500).json({
        code: 'FOLLOWER_HISTORY_FAILED',
        message: 'Failed to get follower history'
      });
    }
  });

  // GET /analytics/followers/current - Get current follower count
  router.get('/followers/current', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, channelType } = req.query;

      logger.info('GET /analytics/followers/current called:', {
        userId,
        accountId,
        channelType
      });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Validate channelType if provided
      const validatedChannelType = validateChannelType(channelType);
      if (channelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`
        });
        return;
      }

      // Verify account belongs to user (supports threads, bluesky, facebook)
      const account = await getAccountByIdMultiChannel(userId, accountId as string, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const count = account.followersCount || 0;

      res.json({
        success: true,
        count
      });

    } catch (error) {
      logger.error('Error getting current follower count:', error);
      res.status(500).json({
        code: 'FOLLOWER_COUNT_FAILED',
        message: 'Failed to get current follower count'
      });
    }
  });

  // GET /analytics/engagement-trend - Get engagement rate trend for sparkline
  router.get('/engagement-trend', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, days = '30' } = req.query;

      logger.info('GET /analytics/engagement-trend called:', { userId, accountId, days });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Verify account belongs to user - check all platforms
      let accountFound = false;
      let accountOwned = false;

      const threadsAccount = await dao.getThreadsAccount(accountId as string);
      if (threadsAccount) {
        accountFound = true;
        accountOwned = threadsAccount.userId === userId;
      }

      if (!accountFound) {
        const blueskyAccount = await dao.getBlueskyAccount(accountId as string);
        if (blueskyAccount) {
          accountFound = true;
          accountOwned = blueskyAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const telegramAccount = await dao.getTelegramAccount(accountId as string);
        if (telegramAccount) {
          accountFound = true;
          accountOwned = telegramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const instagramAccount = await dao.getInstagramAccount(accountId as string);
        if (instagramAccount) {
          accountFound = true;
          accountOwned = instagramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const mastodonAccount = await dao.getMastodonAccount(accountId as string);
        if (mastodonAccount) {
          accountFound = true;
          accountOwned = mastodonAccount.userId === userId;
        }
      }

      if (!accountFound || !accountOwned) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const daysNum = Math.min(parseInt(days as string) || 30, 90);
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysNum);

      // Get posts from the last N days
      const posts = await dao.getThreadsPosts(accountId as string, 100);
      const recentPosts = posts.filter(p => p.publishedAt >= cutoffDate);

      // Group posts by day and calculate daily engagement rate
      const dailyStats: Record<string, { totalEngagement: number; totalViews: number; postCount: number }> = {};

      for (const post of recentPosts) {
        const dateKey = post.publishedAt.toISOString().split('T')[0];
        if (!dailyStats[dateKey]) {
          dailyStats[dateKey] = { totalEngagement: 0, totalViews: 0, postCount: 0 };
        }

        const engagement = (post.metrics?.likes || 0) +
                          (post.metrics?.replies || 0) +
                          (post.metrics?.reposts || 0);
        const views = post.metrics?.views || 0;

        dailyStats[dateKey].totalEngagement += engagement;
        dailyStats[dateKey].totalViews += views;
        dailyStats[dateKey].postCount += 1;
      }

      // Convert to array sorted by date
      const trend = Object.entries(dailyStats)
        .map(([date, stats]) => ({
          date,
          engagementRate: stats.totalViews > 0
            ? parseFloat(((stats.totalEngagement / stats.totalViews) * 100).toFixed(2))
            : 0,
          totalEngagement: stats.totalEngagement,
          totalViews: stats.totalViews,
          postCount: stats.postCount,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      // Calculate overall stats
      const totalEngagement = trend.reduce((sum, d) => sum + d.totalEngagement, 0);
      const totalViews = trend.reduce((sum, d) => sum + d.totalViews, 0);
      const avgEngagementRate = totalViews > 0
        ? parseFloat(((totalEngagement / totalViews) * 100).toFixed(2))
        : 0;

      // Calculate change from first half to second half of period
      const midpoint = Math.floor(trend.length / 2);
      const firstHalf = trend.slice(0, midpoint);
      const secondHalf = trend.slice(midpoint);

      const firstHalfER = firstHalf.length > 0
        ? firstHalf.reduce((sum, d) => sum + d.engagementRate, 0) / firstHalf.length
        : 0;
      const secondHalfER = secondHalf.length > 0
        ? secondHalf.reduce((sum, d) => sum + d.engagementRate, 0) / secondHalf.length
        : 0;
      const erChange = parseFloat((secondHalfER - firstHalfER).toFixed(2));

      res.json({
        success: true,
        accountId,
        period: { days: daysNum, start: cutoffDate.toISOString(), end: new Date().toISOString() },
        trend,
        summary: {
          avgEngagementRate,
          totalEngagement,
          totalViews,
          totalPosts: recentPosts.length,
          erChange,
          erTrend: erChange > 0.1 ? 'up' : erChange < -0.1 ? 'down' : 'stable',
        },
        // Sparkline data (just the engagement rates for easy charting)
        sparkline: trend.map(d => d.engagementRate),
      });

    } catch (error) {
      logger.error('Error getting engagement trend:', error);
      res.status(500).json({
        code: 'ENGAGEMENT_TREND_FAILED',
        message: 'Failed to get engagement trend'
      });
    }
  });

  // GET /analytics/export/csv - Export analytics data as CSV
  router.get('/export/csv', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, type = 'posts', days = '90' } = req.query;

      logger.info('GET /analytics/export/csv called:', { userId, accountId, type, days });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Verify account belongs to user - check all platforms
      let accountFound = false;
      let accountOwned = false;

      const threadsAccount = await dao.getThreadsAccount(accountId as string);
      if (threadsAccount) {
        accountFound = true;
        accountOwned = threadsAccount.userId === userId;
      }

      if (!accountFound) {
        const blueskyAccount = await dao.getBlueskyAccount(accountId as string);
        if (blueskyAccount) {
          accountFound = true;
          accountOwned = blueskyAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const telegramAccount = await dao.getTelegramAccount(accountId as string);
        if (telegramAccount) {
          accountFound = true;
          accountOwned = telegramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const instagramAccount = await dao.getInstagramAccount(accountId as string);
        if (instagramAccount) {
          accountFound = true;
          accountOwned = instagramAccount.userId === userId;
        }
      }

      if (!accountFound) {
        const mastodonAccount = await dao.getMastodonAccount(accountId as string);
        if (mastodonAccount) {
          accountFound = true;
          accountOwned = mastodonAccount.userId === userId;
        }
      }

      if (!accountFound || !accountOwned) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const daysNum = Math.min(parseInt(days as string) || 90, 365);
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysNum);

      let csvContent = '';
      let filename = '';

      if (type === 'posts') {
        // Export posts data
        const posts = await dao.getThreadsPosts(accountId as string, 500);
        const recentPosts = posts.filter(p => p.publishedAt >= cutoffDate);

        // CSV header
        csvContent = 'Post ID,Published At,Text,Likes,Replies,Reposts,Quotes,Views,Engagement Rate,URL\n';

        // CSV rows
        for (const post of recentPosts) {
          const engagement = (post.metrics?.likes || 0) +
                            (post.metrics?.replies || 0) +
                            (post.metrics?.reposts || 0);
          const views = post.metrics?.views || 0;
          const er = views > 0 ? ((engagement / views) * 100).toFixed(2) : '0';

          // Escape text for CSV (handle commas and quotes)
          const escapedText = `"${(post.text || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`;

          csvContent += [
            post.threadsPostId,
            post.publishedAt.toISOString(),
            escapedText,
            post.metrics?.likes || 0,
            post.metrics?.replies || 0,
            post.metrics?.reposts || 0,
            post.metrics?.quotes || 0,
            views,
            er,
            post.url || ''
          ].join(',') + '\n';
        }

        filename = `posts-export-${accountId}-${new Date().toISOString().split('T')[0]}.csv`;

      } else if (type === 'followers') {
        // Export follower history
        const snapshots = await dao.getFollowerSnapshots(accountId as string, cutoffDate);

        csvContent = 'Date,Follower Count,Daily Change\n';

        let prevCount: number | null = null;
        for (const snapshot of snapshots) {
          const change = prevCount !== null ? snapshot.count - prevCount : 0;
          csvContent += [
            snapshot.date,
            snapshot.count,
            change
          ].join(',') + '\n';
          prevCount = snapshot.count;
        }

        filename = `followers-export-${accountId}-${new Date().toISOString().split('T')[0]}.csv`;

      } else {
        res.status(400).json({
          code: 'INVALID_EXPORT_TYPE',
          message: 'type must be "posts" or "followers"'
        });
        return;
      }

      // Set headers for CSV download
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csvContent);

    } catch (error) {
      logger.error('Error exporting analytics:', error);
      res.status(500).json({
        code: 'EXPORT_FAILED',
        message: 'Failed to export analytics data'
      });
    }
  });

  // POST /analytics/followers/snapshot - Manually trigger a follower snapshot
  router.post('/followers/snapshot', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, channelType } = req.body;

      logger.info('POST /analytics/followers/snapshot called:', {
        userId,
        accountId,
        channelType
      });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Validate channelType if provided
      const validatedChannelType = validateChannelType(channelType);
      if (channelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`
        });
        return;
      }

      // Verify account belongs to user (supports threads, bluesky, facebook)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      // Get current follower count from account
      const followersCount = account.followersCount || 0;

      // Save snapshot
      await dao.saveFollowerSnapshot(accountId, followersCount);

      logger.info(`Saved follower snapshot for account ${accountId}: ${followersCount} followers`);

      res.json({
        success: true,
        count: followersCount,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      logger.error('Error tracking follower snapshot:', error);
      res.status(500).json({
        code: 'SNAPSHOT_FAILED',
        message: 'Failed to track follower snapshot'
      });
    }
  });

  return router;
}