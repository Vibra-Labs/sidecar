/**
 * Predictive Analytics API Routes
 *
 * Endpoints for predictions and forecasts:
 * - GET /predictions/best-times/:accountId - Get best time to post predictions
 * - POST /predictions/engagement - Predict engagement for content
 * - GET /predictions/forecast/:accountId - Get weekly engagement forecast
 * - POST /predictions/score-content - Score content before posting
 * - GET /predictions/benchmark/:accountId - Get performance benchmark
 * - GET /predictions/summary/:accountId - Get summary for dashboard
 * - GET /predictions/summary-all - Get aggregated summary across all accounts
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { PredictiveAnalyticsService, ChannelType } from '../services/predictiveAnalytics';
import { standardRateLimit } from '../middleware/rateLimiter';
import logger from '../utils/logger';

// Valid channel types for predictions
const VALID_CHANNEL_TYPES: ChannelType[] = ['threads', 'bluesky', 'instagram', 'facebook', 'mastodon', 'telegram'];

/**
 * Validate accountId format to prevent injection attacks
 * Supports various formats:
 * - Threads/Instagram: numeric IDs
 * - Bluesky: DIDs like "did:plc:abc123"
 * - Facebook: "fb_123456" or numeric page IDs
 * - Mastodon: alphanumeric with underscores
 */
function validateAccountId(accountId: string): boolean {
  if (!accountId || typeof accountId !== 'string') {
    return false;
  }
  // Limit length to reasonable bounds (Firestore doc IDs max 1500 bytes, but typical is much shorter)
  if (accountId.length < 1 || accountId.length > 256) {
    return false;
  }
  // Allow alphanumeric, underscores, hyphens, colons (for DIDs), periods, and @ (for handles)
  // This covers: Threads IDs, Bluesky DIDs (did:plc:xyz), Mastodon IDs, Facebook page IDs
  const validPattern = /^[a-zA-Z0-9_\-:.@]+$/;
  return validPattern.test(accountId);
}

/**
 * Validate and extract channelType from query parameter
 */
function validateChannelType(channelType: any): ChannelType | null {
  if (!channelType) return null;
  if (typeof channelType !== 'string') return null;
  const lower = channelType.toLowerCase() as ChannelType;
  return VALID_CHANNEL_TYPES.includes(lower) ? lower : null;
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

export function createPredictionsRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const predictiveAnalytics = new PredictiveAnalyticsService(dao);

  /**
   * Helper to get account by ID supporting multiple channel types
   */
  async function getAccountByIdMultiChannel(
    userId: string,
    accountId: string,
    channelType?: ChannelType | null
  ): Promise<{ userId: string; channelType: ChannelType } | null> {
    // If channel type is specified, only look in that collection
    if (channelType === 'facebook') {
      const pageId = extractFacebookPageId(accountId);
      if (!pageId) return null;
      const page = await dao.getFacebookPage(userId, pageId);
      if (page && page.userId === userId) {
        return { userId: page.userId, channelType: 'facebook' };
      }
      return null;
    }

    if (channelType === 'bluesky') {
      const account = await dao.getBlueskyAccount(accountId);
      if (account && account.userId === userId) {
        return { userId: account.userId, channelType: 'bluesky' };
      }
      return null;
    }

    if (channelType === 'threads') {
      const account = await dao.getThreadsAccount(accountId);
      if (account && account.userId === userId) {
        return { userId: account.userId, channelType: 'threads' };
      }
      return null;
    }

    if (channelType === 'instagram') {
      const account = await dao.getInstagramAccount(accountId);
      if (account && account.userId === userId) {
        return { userId: account.userId, channelType: 'instagram' };
      }
      return null;
    }

    if (channelType === 'mastodon') {
      const account = await dao.getMastodonAccount(accountId);
      if (account && account.userId === userId) {
        return { userId: account.userId, channelType: 'mastodon' };
      }
      return null;
    }

    // No channel type specified - try all in order
    const threadsAccount = await dao.getThreadsAccount(accountId);
    if (threadsAccount && threadsAccount.userId === userId) {
      return { userId: threadsAccount.userId, channelType: 'threads' };
    }

    const blueskyAccount = await dao.getBlueskyAccount(accountId);
    if (blueskyAccount && blueskyAccount.userId === userId) {
      return { userId: blueskyAccount.userId, channelType: 'bluesky' };
    }

    const instagramAccount = await dao.getInstagramAccount(accountId);
    if (instagramAccount && instagramAccount.userId === userId) {
      return { userId: instagramAccount.userId, channelType: 'instagram' };
    }

    const mastodonAccount = await dao.getMastodonAccount(accountId);
    if (mastodonAccount && mastodonAccount.userId === userId) {
      return { userId: mastodonAccount.userId, channelType: 'mastodon' };
    }

    // Try Facebook with different ID formats
    const facebookPageId = extractFacebookPageId(accountId);
    if (facebookPageId) {
      const facebookPage = await dao.getFacebookPage(userId, facebookPageId);
      if (facebookPage && facebookPage.userId === userId) {
        return { userId: facebookPage.userId, channelType: 'facebook' };
      }
    }

    return null;
  }

  /**
   * GET /predictions/best-times/:accountId
   * Get personalized best time to post predictions
   */
  router.get('/best-times/:accountId', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;
      const { topN = '5', daysBack = '90', channelType: rawChannelType } = req.query;

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      // Validate and constrain query parameters
      const parsedTopN = Math.min(20, Math.max(1, parseInt(topN as string, 10) || 5));
      const parsedDaysBack = Math.min(365, Math.max(1, parseInt(daysBack as string, 10) || 90));

      const result = await predictiveAnalytics.getBestTimesPrediction(accountId, {
        topN: parsedTopN,
        daysBack: parsedDaysBack,
        channelType: account.channelType,
      });

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        ...result,
      });
    } catch (error) {
      logger.error('Error getting best times prediction:', error);
      res.status(500).json({
        code: 'PREDICTION_FAILED',
        message: 'Failed to generate best times prediction',
      });
    }
  });

  /**
   * POST /predictions/engagement
   * Predict engagement for content before publishing
   */
  router.post('/engagement', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, text, scheduledHour, scheduledDay, hasMedia, mediaType, channelType: rawChannelType } = req.body;

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required',
        });
        return;
      }

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      if (!text && !hasMedia) {
        res.status(400).json({
          code: 'MISSING_CONTENT',
          message: 'text or media content is required',
        });
        return;
      }

      // Validate text length
      if (text && text.length > 10000) {
        res.status(400).json({
          code: 'TEXT_TOO_LONG',
          message: 'Text content exceeds maximum length',
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      const prediction = await predictiveAnalytics.predictEngagement(accountId, {
        text: text || '',
        scheduledHour,
        scheduledDay,
        hasMedia,
        mediaType,
        channelType: account.channelType,
        userId, // Enable calibration from past predictions
      });

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        prediction,
      });
    } catch (error) {
      logger.error('Error predicting engagement:', error);
      res.status(500).json({
        code: 'PREDICTION_FAILED',
        message: 'Failed to predict engagement',
      });
    }
  });

  /**
   * GET /predictions/forecast/:accountId
   * Get weekly engagement forecast
   */
  router.get('/forecast/:accountId', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;
      const { weeksAhead = '4', weeksBack = '12', channelType: rawChannelType } = req.query;

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      // Validate and constrain query parameters
      const parsedWeeksAhead = Math.min(12, Math.max(1, parseInt(weeksAhead as string, 10) || 4));
      const parsedWeeksBack = Math.min(52, Math.max(4, parseInt(weeksBack as string, 10) || 12));

      const forecast = await predictiveAnalytics.getWeeklyForecast(accountId, {
        weeksAhead: parsedWeeksAhead,
        weeksBack: parsedWeeksBack,
        channelType: account.channelType,
      });

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        ...forecast,
      });
    } catch (error) {
      logger.error('Error generating forecast:', error);
      res.status(500).json({
        code: 'FORECAST_FAILED',
        message: 'Failed to generate weekly forecast',
      });
    }
  });

  /**
   * POST /predictions/score-content
   * Score content before posting
   */
  router.post('/score-content', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, text, scheduledHour, scheduledDay, hasMedia, mediaType, hashtags, channelType: rawChannelType } = req.body;

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required',
        });
        return;
      }

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      // Validate text length
      if (text && text.length > 10000) {
        res.status(400).json({
          code: 'TEXT_TOO_LONG',
          message: 'Text content exceeds maximum length',
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      const score = await predictiveAnalytics.scoreContent(accountId, {
        text: text || '',
        scheduledHour,
        scheduledDay,
        hasMedia,
        mediaType,
        hashtags,
        channelType: account.channelType,
      });

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        score,
      });
    } catch (error) {
      logger.error('Error scoring content:', error);
      res.status(500).json({
        code: 'SCORING_FAILED',
        message: 'Failed to score content',
      });
    }
  });

  /**
   * GET /predictions/benchmark/:accountId
   * Get performance benchmark
   */
  router.get('/benchmark/:accountId', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;
      const { channelType: rawChannelType } = req.query;

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      const benchmark = await predictiveAnalytics.getPerformanceBenchmark(accountId, {
        channelType: account.channelType,
      });

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        ...benchmark,
      });
    } catch (error) {
      logger.error('Error generating benchmark:', error);
      res.status(500).json({
        code: 'BENCHMARK_FAILED',
        message: 'Failed to generate performance benchmark',
      });
    }
  });

  /**
   * GET /predictions/summary/:accountId
   * Get a summary of all predictions for dashboard widget
   */
  router.get('/summary/:accountId', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId } = req.params;
      const { channelType: rawChannelType } = req.query;

      // Validate accountId format
      if (!validateAccountId(accountId)) {
        res.status(400).json({
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID format',
        });
        return;
      }

      // Validate channel type if provided
      const validatedChannelType = validateChannelType(rawChannelType);
      if (rawChannelType && !validatedChannelType) {
        res.status(400).json({
          code: 'INVALID_CHANNEL_TYPE',
          message: `Invalid channel type. Must be one of: ${VALID_CHANNEL_TYPES.join(', ')}`,
        });
        return;
      }

      // Verify account belongs to user (multi-channel)
      const account = await getAccountByIdMultiChannel(userId, accountId, validatedChannelType);
      if (!account) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user',
        });
        return;
      }

      // Fetch all predictions in parallel (with channelType)
      const [bestTimes, forecast, benchmark] = await Promise.all([
        predictiveAnalytics.getBestTimesPrediction(accountId, { topN: 3, channelType: account.channelType }),
        predictiveAnalytics.getWeeklyForecast(accountId, { weeksAhead: 2, channelType: account.channelType }),
        predictiveAnalytics.getPerformanceBenchmark(accountId, { channelType: account.channelType }),
      ]);

      res.json({
        success: true,
        accountId,
        channelType: account.channelType,
        summary: {
          nextBestTime: bestTimes.nextBestSlot,
          dataQuality: bestTimes.dataQuality,
          weeklyTrend: forecast.trend,
          weeklyGrowthRate: forecast.growthRate,
          performanceTrend: benchmark.trend,
          avgEngagement: benchmark.yourAvgEngagement,
          topRecommendation: benchmark.recommendations[0] || null,
        },
        bestTimes: bestTimes.predictions,
        forecast: forecast.forecasts,
        benchmark,
      });
    } catch (error) {
      logger.error('Error generating prediction summary:', error);
      res.status(500).json({
        code: 'SUMMARY_FAILED',
        message: 'Failed to generate prediction summary',
      });
    }
  });

  /**
   * GET /predictions/summary-all
   * Get aggregated predictions across all user accounts
   * Used when "All Accounts" is selected in the UI
   */
  router.get('/summary-all', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      // Fetch all user accounts across all platforms
      const [threadsAccounts, blueskyAccounts, instagramAccounts, mastodonAccounts, facebookPages] = await Promise.all([
        dao.getUserThreadsAccounts(userId),
        dao.getUserBlueskyAccounts(userId),
        dao.getUserInstagramAccounts(userId),
        dao.getUserMastodonAccounts(userId),
        dao.getUserFacebookPages(userId),
      ]);

      // Build account list with channel types
      // Note: accountId must match the composite format used when storing posts
      const allAccounts: { accountId: string; channelType: ChannelType; username?: string }[] = [
        ...threadsAccounts.map(a => ({
          accountId: `${userId}_${a.threadsUserId}`,
          channelType: 'threads' as ChannelType,
          username: a.handle,
        })),
        ...blueskyAccounts.map(a => ({
          accountId: `${userId}_${a.blueskyDid}`,
          channelType: 'bluesky' as ChannelType,
          username: a.handle,
        })),
        ...instagramAccounts.map(a => ({
          accountId: `${userId}_${a.instagramUserId}`,
          channelType: 'instagram' as ChannelType,
          username: a.username,
        })),
        ...mastodonAccounts.map(a => {
          // Mastodon accountId format: {userId}_{mastodonUserId}_{cleanInstance}
          const cleanInstance = a.instance.replace(/^https?:\/\//, '').replace(/\//g, '_');
          return {
            accountId: `${userId}_${a.mastodonUserId}_${cleanInstance}`,
            channelType: 'mastodon' as ChannelType,
            username: a.handle,
          };
        }),
        ...facebookPages.map(a => ({
          accountId: `${userId}_${a.pageId}`,
          channelType: 'facebook' as ChannelType,
          username: a.name,
        })),
      ];

      if (allAccounts.length === 0) {
        res.json({
          success: true,
          accountCount: 0,
          message: 'No connected accounts found',
          summaries: [],
          aggregated: null,
        });
        return;
      }

      // Fetch predictions for each account in parallel (limit to avoid overwhelming)
      const accountPromises = allAccounts.slice(0, 10).map(async (account) => {
        try {
          const [bestTimes, benchmark] = await Promise.all([
            predictiveAnalytics.getBestTimesPrediction(account.accountId, { topN: 3, channelType: account.channelType }),
            predictiveAnalytics.getPerformanceBenchmark(account.accountId, { channelType: account.channelType }),
          ]);
          // Return in format expected by frontend (platform, summary nested object)
          return {
            accountId: account.accountId,
            platform: account.channelType, // Frontend expects 'platform' not 'channelType'
            username: account.username,
            name: account.username, // Alias for display
            summary: {
              avgEngagement: benchmark.yourAvgEngagement,
              performanceTrend: benchmark.trend,
              nextBestTime: bestTimes.nextBestSlot,
              dataQuality: bestTimes.dataQuality,
              topRecommendation: benchmark.recommendations[0] || null,
            },
          };
        } catch (err) {
          logger.error(`Error fetching predictions for ${account.accountId}:`, err);
          return {
            accountId: account.accountId,
            platform: account.channelType,
            username: account.username,
            name: account.username,
            error: 'Failed to fetch predictions',
          };
        }
      });

      const accounts = await Promise.all(accountPromises);

      // Calculate aggregated stats
      const validAccounts = accounts.filter(a => !('error' in a) && a.summary?.avgEngagement != null);

      // Determine overall trend based on majority
      let overallTrend = 'stable';
      if (validAccounts.length > 0) {
        const trendingUp = validAccounts.filter(a => a.summary?.performanceTrend === 'improving').length;
        const trendingDown = validAccounts.filter(a => a.summary?.performanceTrend === 'declining').length;
        if (trendingUp > trendingDown) overallTrend = 'improving';
        else if (trendingDown > trendingUp) overallTrend = 'declining';
      }

      const aggregated = validAccounts.length > 0 ? {
        totalAccounts: allAccounts.length,
        accountsWithData: validAccounts.length,
        avgEngagement: validAccounts.reduce((sum, a) => sum + (a.summary?.avgEngagement || 0), 0) / validAccounts.length,
        overallTrend,
        channelBreakdown: {
          threads: accounts.filter(a => a.platform === 'threads').length,
          bluesky: accounts.filter(a => a.platform === 'bluesky').length,
          instagram: accounts.filter(a => a.platform === 'instagram').length,
          facebook: accounts.filter(a => a.platform === 'facebook').length,
          mastodon: accounts.filter(a => a.platform === 'mastodon').length,
        },
      } : null;

      res.json({
        success: true,
        accounts, // Frontend expects 'accounts' not 'summaries'
        aggregated,
      });
    } catch (error) {
      logger.error('Error generating all-accounts summary:', error);
      res.status(500).json({
        code: 'SUMMARY_ALL_FAILED',
        message: 'Failed to generate aggregated prediction summary',
      });
    }
  });

  return router;
}
