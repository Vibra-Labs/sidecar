/**
 * Evergreen Post Recycling Routes
 *
 * API endpoints for managing evergreen content that gets recycled over time.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { PostingTimeAnalyticsService } from '../services/postingTimeAnalytics';
import { getContentVariationService } from '../services/contentVariationService';
import { ChannelType, CHANNEL_CONFIGS } from '../types/channel';
import logger from '../utils/logger';

export function createEvergreenRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const analyticsService = new PostingTimeAnalyticsService(dao);

  /**
   * POST /evergreen
   * Mark a post as evergreen (add to library)
   */
  router.post('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const {
        sourcePostId,
        content,
        media,
        channelType,
        accountId,
        qualificationMethod = 'manual',
        engagementScore,
        engagementMetrics,
        recyclingConfig,
        topics,
      } = req.body;

      // Validate required fields
      if (!content || !channelType || !accountId) {
        res.status(400).json({
          code: 'MISSING_FIELDS',
          message: 'content, channelType, and accountId are required',
        });
        return;
      }

      // Validate channel type
      if (!CHANNEL_CONFIGS[channelType as ChannelType]) {
        res.status(400).json({
          code: 'INVALID_CHANNEL',
          message: `Invalid channel type: ${channelType}`,
        });
        return;
      }

      // Get user's recycling settings for defaults
      const settings = await dao.getRecyclingSettings(userId);

      // Build recycling config with defaults
      // Auto-recycle is OFF by default - users can enable it or manually recycle
      const finalRecyclingConfig = {
        enabled: recyclingConfig?.enabled ?? false,
        minIntervalDays: recyclingConfig?.minIntervalDays ?? settings.defaultMinIntervalDays ?? 28,
        maxCycles: recyclingConfig?.maxCycles ?? settings.defaultMaxCycles ?? 3,
        cyclesCompleted: 0,
        useAIVariations: recyclingConfig?.useAIVariations ?? settings.defaultUseAIVariations ?? true,
        platforms: recyclingConfig?.platforms ?? [channelType],
      };

      // Save evergreen post (only include defined fields)
      const evergreenData: any = {
        accountId,
        channelType,
        sourceType: sourcePostId ? 'published' : 'manual',
        originalContent: content,
        qualificationMethod: qualificationMethod as 'auto_engagement' | 'manual',
        recyclingConfig: finalRecyclingConfig,
      };

      // Only add optional fields if they exist
      if (sourcePostId) evergreenData.sourcePostId = sourcePostId;
      if (media && media.length > 0) evergreenData.originalMedia = media;
      if (engagementScore !== undefined) evergreenData.engagementScore = engagementScore;
      if (engagementMetrics) evergreenData.engagementMetrics = engagementMetrics;
      if (topics && topics.length > 0) evergreenData.topics = topics;

      const evergreenId = await dao.saveEvergreenPost(userId, evergreenData);

      logger.info(`[Evergreen] Created evergreen post ${evergreenId} for user ${userId}`);

      res.status(201).json({
        success: true,
        id: evergreenId,
        message: 'Post added to evergreen library',
      });
    } catch (error) {
      logger.error('POST /evergreen error:', error);
      res.status(500).json({
        code: 'CREATE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to create evergreen post',
      });
    }
  });

  /**
   * GET /evergreen
   * List user's evergreen posts
   */
  router.get('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const {
        accountId,
        status,
        limit = '20',
        offset = '0',
      } = req.query;

      const result = await dao.getEvergreenPosts(userId, {
        accountId: accountId as string,
        status: status as 'active' | 'paused' | 'completed',
        limit: parseInt(limit as string, 10),
        offset: parseInt(offset as string, 10),
      });

      res.json({
        success: true,
        posts: result.posts,
        total: result.total,
        limit: parseInt(limit as string, 10),
        offset: parseInt(offset as string, 10),
      });
    } catch (error) {
      logger.error('GET /evergreen error:', error);
      res.status(500).json({
        code: 'FETCH_FAILED',
        message: error instanceof Error ? error.message : 'Failed to fetch evergreen posts',
      });
    }
  });

  /**
   * GET /evergreen/suggestions
   * Get AI-suggested posts to mark as evergreen
   */
  router.get('/suggestions', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const { accountId, channelType } = req.query;

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId query parameter is required',
        });
        return;
      }

      const suggestions = await analyticsService.getSuggestedEvergreenPosts(
        userId,
        accountId as string,
        undefined,
        channelType as string
      );

      res.json({
        success: true,
        suggestions,
        count: suggestions.length,
      });
    } catch (error) {
      logger.error('GET /evergreen/suggestions error:', error);
      res.status(500).json({
        code: 'SUGGESTIONS_FAILED',
        message: error instanceof Error ? error.message : 'Failed to get suggestions',
      });
    }
  });

  /**
   * GET /evergreen/stats/overview
   * Get recycling statistics for the user
   * NOTE: Must be defined BEFORE /:id routes
   */
  router.get('/stats/overview', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const [stats, usage] = await Promise.all([
        dao.getRecyclingStats(userId),
        dao.getMonthlyRecycleUsage(userId),
      ]);

      res.json({
        success: true,
        stats: {
          ...stats,
          monthlyUsage: usage,
        },
      });
    } catch (error) {
      logger.error('GET /evergreen/stats/overview error:', error);
      res.status(500).json({
        code: 'STATS_FAILED',
        message: error instanceof Error ? error.message : 'Failed to fetch statistics',
      });
    }
  });

  /**
   * GET /evergreen/settings
   * Get user's recycling settings
   * NOTE: Must be defined BEFORE /:id routes
   */
  router.get('/settings', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const settings = await dao.getRecyclingSettings(userId);

      res.json({
        success: true,
        settings,
      });
    } catch (error) {
      logger.error('GET /evergreen/settings error:', error);
      res.status(500).json({
        code: 'SETTINGS_FAILED',
        message: error instanceof Error ? error.message : 'Failed to fetch settings',
      });
    }
  });

  /**
   * PUT /evergreen/settings
   * Update user's recycling settings
   * NOTE: Must be defined BEFORE /:id routes
   */
  router.put('/settings', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const {
        enabled,
        autoQualifyEnabled,
        engagementThreshold,
        defaultMinIntervalDays,
        defaultMaxCycles,
        defaultUseAIVariations,
        blacklistedTopics,
      } = req.body;

      await dao.updateRecyclingSettings(userId, {
        enabled,
        autoQualifyEnabled,
        engagementThreshold,
        defaultMinIntervalDays,
        defaultMaxCycles,
        defaultUseAIVariations,
        blacklistedTopics,
      });

      const updated = await dao.getRecyclingSettings(userId);

      res.json({
        success: true,
        message: 'Recycling settings updated',
        settings: updated,
      });
    } catch (error) {
      logger.error('PUT /evergreen/settings error:', error);
      res.status(500).json({
        code: 'UPDATE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to update settings',
      });
    }
  });

  /**
   * GET /evergreen/:id
   * Get single evergreen post with full history
   */
  router.get('/:id', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { id } = req.params;

      const post = await dao.getEvergreenPost(userId, id);

      if (!post) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: 'Evergreen post not found',
        });
        return;
      }

      res.json({
        success: true,
        post,
      });
    } catch (error) {
      logger.error('GET /evergreen/:id error:', error);
      res.status(500).json({
        code: 'FETCH_FAILED',
        message: error instanceof Error ? error.message : 'Failed to fetch evergreen post',
      });
    }
  });

  /**
   * PATCH /evergreen/:id
   * Update evergreen post configuration
   */
  router.patch('/:id', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { id } = req.params;

      const { recyclingConfig, topics, isActive, originalContent } = req.body;

      // Validate originalContent if provided
      if (originalContent !== undefined) {
        if (typeof originalContent !== 'string') {
          res.status(400).json({
            code: 'INVALID_CONTENT',
            message: 'originalContent must be a string',
          });
          return;
        }
        if (originalContent.trim().length === 0) {
          res.status(400).json({
            code: 'EMPTY_CONTENT',
            message: 'originalContent cannot be empty',
          });
          return;
        }
        if (originalContent.length > 10000) {
          res.status(400).json({
            code: 'CONTENT_TOO_LONG',
            message: 'originalContent cannot exceed 10,000 characters',
          });
          return;
        }
      }

      // Verify post exists
      const existing = await dao.getEvergreenPost(userId, id);
      if (!existing) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: 'Evergreen post not found',
        });
        return;
      }

      await dao.updateEvergreenPost(userId, id, {
        recyclingConfig,
        topics,
        isActive,
        originalContent,
      });

      const updated = await dao.getEvergreenPost(userId, id);

      res.json({
        success: true,
        message: 'Evergreen post updated',
        post: updated,
      });
    } catch (error) {
      logger.error('PATCH /evergreen/:id error:', error);
      res.status(500).json({
        code: 'UPDATE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to update evergreen post',
      });
    }
  });

  /**
   * DELETE /evergreen/:id
   * Remove post from evergreen library (soft delete)
   */
  router.delete('/:id', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { id } = req.params;

      // Verify post exists
      const existing = await dao.getEvergreenPost(userId, id);
      if (!existing) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: 'Evergreen post not found',
        });
        return;
      }

      await dao.deleteEvergreenPost(userId, id);

      res.json({
        success: true,
        message: 'Post removed from evergreen library',
      });
    } catch (error) {
      logger.error('DELETE /evergreen/:id error:', error);
      res.status(500).json({
        code: 'DELETE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to delete evergreen post',
      });
    }
  });

  /**
   * POST /evergreen/:id/recycle-now
   * Manually trigger an immediate recycle
   */
  router.post('/:id/recycle-now', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { id } = req.params;
      const { scheduledFor, platform } = req.body;

      // IMPORTANT: Verify post exists BEFORE checking/incrementing usage
      // This prevents attackers from draining quota with invalid post IDs
      const evergreen = await dao.getEvergreenPost(userId, id);
      if (!evergreen) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: 'Evergreen post not found',
        });
        return;
      }

      // Check monthly recycle limit for free users (after post validation)
      const { allowed, usage } = await dao.checkAndIncrementRecycleUsage(userId);
      if (!allowed) {
        res.status(403).json({
          code: 'RECYCLE_LIMIT_REACHED',
          message: `You've reached your monthly limit of ${usage.limit} recycles. Upgrade to Premium for unlimited recycling.`,
          usage,
        });
        return;
      }

      // Generate variation if AI variations enabled
      let content = evergreen.originalContent;
      let usedFallback = false;
      if (evergreen.recyclingConfig?.useAIVariations) {
        try {
          const variationService = getContentVariationService();
          const result = await variationService.generateVariations({
            originalContent: evergreen.originalContent,
            platform: (platform || evergreen.channelType) as ChannelType,
          });
          if (result.variations.length > 0) {
            content = result.variations[result.selectedIndex];
          }
        } catch (varError) {
          logger.warn('[Evergreen] Failed to generate variation, using original:', varError);
          usedFallback = true;
        }
      }

      // Calculate scheduled time (default: next hour)
      const scheduleTime = scheduledFor
        ? new Date(scheduledFor)
        : new Date(Date.now() + 60 * 60 * 1000);

      // Create scheduled post
      const scheduledPostId = await dao.saveScheduledPost(
        userId,
        evergreen.accountId,
        {
          text: content,
          scheduledFor: scheduleTime,
          status: 'scheduled',
          generatedByAI: evergreen.recyclingConfig?.useAIVariations || false,
          topics: evergreen.topics,
        }
      );

      // Record recycling event
      await dao.recordRecyclingEvent(userId, id, {
        scheduledPostId,
        variationUsed: content,
        channelType: platform || evergreen.channelType,
      });

      const response: {
        success: boolean;
        message: string;
        scheduledPostId: string;
        scheduledFor: string;
        content: string;
        warning?: string;
      } = {
        success: true,
        message: 'Recycle scheduled',
        scheduledPostId,
        scheduledFor: scheduleTime.toISOString(),
        content,
      };

      // Warn user if AI variation failed and fallback was used
      if (usedFallback) {
        response.warning = 'AI variation was unavailable, used original content instead';
      }

      res.status(201).json(response);
    } catch (error) {
      logger.error('POST /evergreen/:id/recycle-now error:', error);
      res.status(500).json({
        code: 'RECYCLE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to schedule recycle',
      });
    }
  });

  /**
   * POST /evergreen/:id/preview-variation
   * Preview AI-generated variations without scheduling
   * Rate limited to prevent AI API abuse
   */
  router.post('/:id/preview-variation', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { id } = req.params;
      const { platform, count = 3 } = req.body;

      // Rate limiting: Check AI variation preview usage (10 per hour for free, 50 for premium)
      const rateLimitResult = await dao.checkVariationPreviewRateLimit(userId);
      if (!rateLimitResult.allowed) {
        res.status(429).json({
          code: 'RATE_LIMIT_EXCEEDED',
          message: `You've exceeded the variation preview limit (${rateLimitResult.limit}/hour). Please try again later.`,
          retryAfter: rateLimitResult.retryAfterSeconds,
        });
        return;
      }

      // Verify post exists
      const evergreen = await dao.getEvergreenPost(userId, id);
      if (!evergreen) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: 'Evergreen post not found',
        });
        return;
      }

      // Get brand profile for better variations (optional, gracefully handle if not set)
      let brandProfile = null;
      try {
        brandProfile = await dao.getBrandProfile(userId);
      } catch (profileError) {
        logger.warn('[Evergreen] Could not fetch brand profile, generating variations without it:', profileError);
      }

      const variationService = getContentVariationService();
      const result = await variationService.generateVariations({
        originalContent: evergreen.originalContent,
        platform: (platform || evergreen.channelType) as ChannelType,
        brandProfile: brandProfile || undefined, // Pass undefined if null to use defaults
        variationCount: Math.min(count, 5),
      });

      res.json({
        success: true,
        original: evergreen.originalContent,
        variations: result.variations,
        selectedIndex: result.selectedIndex,
        confidence: result.confidence,
      });
    } catch (error) {
      logger.error('POST /evergreen/:id/preview-variation error:', error);
      res.status(500).json({
        code: 'VARIATION_FAILED',
        message: error instanceof Error ? error.message : 'Failed to generate variations',
      });
    }
  });

  return router;
}
