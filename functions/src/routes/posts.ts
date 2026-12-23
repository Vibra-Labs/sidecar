import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { AIAnalysisService } from '../services/aiAnalysis';
import logger from '../utils/logger';
import {
  validatePostAgainstLimits,
  validatePosts,
  validatePostsWithOverrides,
  validateContentForPlatforms,
  getAllPlatformLimits,
  LimitViolation,
  PostWithOverrides,
} from '../config/platformLimits';
import { ChannelType } from '../types/channel';
import { publishPost, trackPublishedPost } from '../services/publishingService';
import { alertPublishFailed } from '../services/slackAlerts';
import { LIMITS } from '../config/limits';
import { parsePostsLimit, parseBeforeParam, buildNextCursor } from '../utils/postPagination';

export function createPostsRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  const toIso = (value: any): string => {
    try {
      if (!value) return new Date(0).toISOString();
      if (value instanceof Date) return value.toISOString();
      if (typeof value.toDate === 'function') return value.toDate().toISOString();
      return new Date(value).toISOString();
    } catch {
      return new Date(0).toISOString();
    }
  };

  // GET /posts
  router.get('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const { accountId, limit = '50', after, before, channelType } = req.query;
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      logger.info('GET /posts called:', { accountId, limit, after, before, channelType, userId: userId });

      if (!accountId) {
        res.status(400).json({ code: 'MISSING_ACCOUNT_ID', message: 'accountId query parameter is required' });
        return;
      }

      // `before` cursor pages backwards through the post archive
      const beforeDate = parseBeforeParam(before);
      if (beforeDate === null) {
        res.status(400).json({ code: 'INVALID_BEFORE', message: 'before must be a valid ISO date string' });
        return;
      }

      // Verify account belongs to user based on channel type
      let accountFound = false;
      let accountOwned = false;
      const channel = (channelType as string) || 'threads';

      if (channel === 'instagram') {
        const account = await dao.getInstagramAccount(accountId as string);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channel === 'facebook') {
        const pageId = (accountId as string).includes('_')
          ? (accountId as string).split('_').pop()
          : accountId as string;
        const page = await dao.getFacebookPage(userId, pageId as string);
        if (page) {
          accountFound = true;
          accountOwned = true;
        }
      } else if (channel === 'bluesky') {
        const account = await dao.getBlueskyAccount(accountId as string);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channel === 'mastodon') {
        const account = await dao.getMastodonAccount(accountId as string);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channel === 'telegram') {
        const account = await dao.getTelegramAccount(accountId as string);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else {
        // Default: Threads
        const account = await dao.getThreadsAccount(accountId as string);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      }

      logger.info('Account found:', { accountFound, accountOwned, channelType: channel });

      if (!accountFound || !accountOwned) {
        res.status(403).json({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found or not owned by user' });
        return;
      }

      const limitNum = parsePostsLimit(limit, 50); // Cap at 500
      const afterDate = after ? after as string : undefined;

      let posts: any[] = [];
      try {
        if (channel === 'instagram') {
          posts = await dao.getInstagramPosts(accountId as string, limitNum, beforeDate);
        } else if (channel === 'facebook' || channel === 'telegram') {
          // Facebook/Telegram posts are not synced yet, return empty
          posts = [];
        } else if (channel === 'bluesky') {
          posts = await dao.getBlueskyPosts(accountId as string, limitNum, beforeDate);
        } else if (channel === 'mastodon') {
          posts = await dao.getMastodonPosts(accountId as string, limitNum, beforeDate);
        } else {
          posts = await dao.getThreadsPosts(accountId as string, limitNum, afterDate, beforeDate);
        }
      } catch (firestoreError: any) {
        const msg = String(firestoreError?.message || firestoreError);
        logger.error('Firestore query failed in GET /posts:', msg);
        if (msg.includes('FAILED_PRECONDITION') || msg.includes('index')) {
          res.status(400).json({ code: 'INDEX_REQUIRED', message: 'The query requires a Firestore index. Deploy firestore.indexes.json.' });
          return;
        }
        res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch posts (Firestore error).' });
        return;
      }
      logger.info('Posts retrieved:', { count: posts.length, channelType: channel });

      // Transform posts for API response (format varies by channel)
      // Different platforms use different field names for content:
      // - Threads: text
      // - Instagram: caption
      // - Bluesky: text (from record.text)
      // - Mastodon: content
      // - Facebook: message
      const postsResponse = posts.map(post => ({
        id: post.threadsPostId || post.instagramPostId || post.blueskyPostId || post.mastodonPostId || post.id,
        text: post.text || post.content || post.caption || post.message || '',
        url: post.url || post.permalink || '',
        publishedAt: post.publishedAt?.toISOString?.() || new Date(0).toISOString(),
        media: (post.media || []).filter((m: any) => m.url || m.thumbnailUrl),
        metrics: post.metrics || {},
        ingestedAt: post.ingestedAt?.toISOString?.() || new Date().toISOString(),
        channelType: channel,
      }));

      res.json({ posts: postsResponse, nextCursor: buildNextCursor(posts, limitNum) });
    } catch (error) {
      logger.error('Get posts error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch posts' });
    }
  });

  // POST /posts/schedule - Schedule generated posts
  // Supports `scheduleValidOnly: true` to schedule posts that pass platform limits
  // even if some posts fail validation
  router.post('/schedule', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { posts, scheduleValidOnly = false } = req.body;

      logger.info('POST /posts/schedule called:', {
        userId: userId,
        postsCount: posts?.length,
        scheduleValidOnly
      });
      // Debug: Log media info for first post
      if (posts?.length > 0) {
        logger.info('📸 First post media check:', {
          hasMedia: !!posts[0]?.media,
          mediaLength: posts[0]?.media?.length || 0,
          mediaUrls: posts[0]?.media?.map((m: any) => m.url?.substring(0, 60)) || [],
          content: posts[0]?.content?.substring(0, 30) || '(no content)'
        });
      }

      if (!posts || !Array.isArray(posts) || posts.length === 0) {
        res.status(400).json({
          code: 'INVALID_POSTS',
          message: 'Posts array is required and must not be empty'
        });
        return;
      }

      // First pass: basic validation and collect posts with platform info
      const postsToValidate: Array<{
        original: any;
        channelType: ChannelType;
        accountId: string;
        content: string;  // Effective content (may be from platformContent override)
        originalContent: string;  // Original shared content
        platformContent?: Partial<Record<ChannelType, string>>;
        media?: any[];
      }> = [];

      for (const post of posts) {
        const channelType = (post.channelType || 'threads') as ChannelType;

        // Check for platform-specific content override
        const effectiveContent = post.platformContent?.[channelType] ?? post.content ?? '';

        // Must have either content or media (or both)
        const hasContent = effectiveContent && effectiveContent.trim().length > 0;
        const hasMedia = Array.isArray(post.media) && post.media.length > 0;

        if (!hasContent && !hasMedia) {
          res.status(400).json({
            code: 'INVALID_POST_DATA',
            message: 'Each post must have content, media, or both'
          });
          return;
        }

        if (!post.scheduledFor || !post.accountId) {
          res.status(400).json({
            code: 'INVALID_POST_DATA',
            message: 'Each post must have scheduledFor and accountId'
          });
          return;
        }

        // Validate channelType if provided
        const validChannelTypes = ['threads', 'bluesky', 'facebook', 'instagram', 'telegram', 'mastodon'];
        if (post.channelType && !validChannelTypes.includes(post.channelType)) {
          res.status(400).json({
            code: 'INVALID_CHANNEL_TYPE',
            message: `Invalid channel type "${post.channelType}". Must be one of: ${validChannelTypes.join(', ')}`,
            failedPost: { channelType: post.channelType, accountId: post.accountId }
          });
          return;
        }

        // Validate media array (max 10 items for carousel)
        if (hasMedia && post.media.length > 10) {
          res.status(400).json({
            code: 'TOO_MUCH_MEDIA',
            message: 'Maximum 10 media items allowed per post'
          });
          return;
        }

        postsToValidate.push({
          original: post,
          channelType,
          accountId: post.accountId,
          content: effectiveContent,
          originalContent: post.content || '',
          platformContent: post.platformContent,
          media: post.media,
        });
      }

      // Second pass: validate against platform limits (using effective content)
      const validationResult = validatePosts(postsToValidate.map((p, i) => ({
        id: p.original.id || `post_${i}`,
        accountId: p.accountId,
        channelType: p.channelType,
        content: p.content,  // Uses effective content (with overrides applied)
        media: p.media,
      })));

      // If there are violations and scheduleValidOnly is false, return error with details
      if (!validationResult.allValid && !scheduleValidOnly) {
        logger.info('Platform limit violations detected:', validationResult.invalidPosts);

        res.status(400).json({
          code: 'PLATFORM_LIMITS_EXCEEDED',
          message: 'One or more posts exceed platform limits',
          violations: validationResult.invalidPosts.map(p => ({
            postId: p.postId,
            accountId: p.accountId,
            violations: p.violations,
          })),
          platformSummary: validationResult.platformSummary,
          validPostsCount: validationResult.validPosts.length,
          invalidPostsCount: validationResult.invalidPosts.length,
          hint: 'Use platformContent to set different content per platform, or set scheduleValidOnly=true to schedule only valid posts',
        });
        return;
      }

      // Determine which posts to schedule
      const validPostIds = new Set(validationResult.validPosts.map(p => p.postId));
      const postsToSchedule = scheduleValidOnly
        ? postsToValidate.filter((p, i) => validPostIds.has(p.original.id || `post_${i}`))
        : postsToValidate;

      if (postsToSchedule.length === 0) {
        res.status(400).json({
          code: 'NO_VALID_POSTS',
          message: 'No posts passed platform limit validation',
          violations: validationResult.invalidPosts.map(p => ({
            postId: p.postId,
            accountId: p.accountId,
            violations: p.violations,
          })),
          platformSummary: validationResult.platformSummary,
        });
        return;
      }

      // Free tier: cap the number of posts queued at one time
      const isPremium = await dao.isPremiumUser(userId);
      if (!isPremium) {
        const queuedCount = await dao.countQueuedScheduledPosts(userId);
        const limit = LIMITS.FREE_TIER.MAX_SCHEDULED_POSTS;
        if (queuedCount + postsToSchedule.length > limit) {
          res.status(403).json({
            success: false,
            code: 'FREE_TIER_SCHEDULE_LIMIT',
            error: `Free plan allows ${limit} scheduled posts at a time`,
            limit,
            current: queuedCount,
          });
          return;
        }
      }

      // Third pass: verify account ownership and build scheduled posts
      const scheduledPosts = [];
      for (const postData of postsToSchedule) {
        const post = postData.original;
        const hasMedia = Array.isArray(post.media) && post.media.length > 0;

        // Verify account belongs to user and check account status
        let accountFound = false;
        let accountOwned = false;
        let accountStatus = 'active';
        let accountName = '';
        let detectedChannelType = post.channelType || 'threads';

        // Try Threads account first
        try {
          const threadsAccount = await dao.getThreadsAccount(post.accountId);
          if (threadsAccount) {
            accountFound = true;
            accountOwned = threadsAccount.userId === userId;
            accountStatus = threadsAccount.status;
            accountName = threadsAccount.handle || threadsAccount.displayName || 'Threads account';
            detectedChannelType = 'threads';
          }
        } catch (e) {
          // Not a Threads account, try other platforms
        }

        // If not found in Threads, try Bluesky
        if (!accountFound) {
          try {
            const blueskyAccount = await dao.getBlueskyAccount(post.accountId);
            if (blueskyAccount) {
              accountFound = true;
              accountOwned = blueskyAccount.userId === userId;
              accountStatus = blueskyAccount.status;
              accountName = blueskyAccount.handle || blueskyAccount.displayName || 'Bluesky account';
              detectedChannelType = 'bluesky';
            }
          } catch (e) {
            // Not found in Bluesky either
          }
        }

        // If not found in Threads or Bluesky, try Facebook
        if (!accountFound) {
          try {
            const facebookPage = await dao.getFacebookPage(userId, post.accountId);
            if (facebookPage) {
              accountFound = true;
              accountOwned = true; // getFacebookPage already checks userId
              accountStatus = facebookPage.status;
              accountName = facebookPage.name || 'Facebook page';
              detectedChannelType = 'facebook';
            }
          } catch (e) {
            // Not found in Facebook either
          }
        }

        // If not found in other platforms, try Instagram
        if (!accountFound) {
          try {
            const instagramAccount = await dao.getInstagramAccount(post.accountId);
            if (instagramAccount) {
              accountFound = true;
              accountOwned = instagramAccount.userId === userId;
              accountStatus = instagramAccount.status;
              accountName = instagramAccount.username || 'Instagram account';
              detectedChannelType = 'instagram';
            }
          } catch (e) {
            // Not found in Instagram either
          }
        }

        // If not found in other platforms, try Mastodon
        if (!accountFound) {
          try {
            const mastodonAccount = await dao.getMastodonAccount(post.accountId);
            if (mastodonAccount) {
              accountFound = true;
              accountOwned = mastodonAccount.userId === userId;
              accountStatus = mastodonAccount.status || 'active';
              accountName = mastodonAccount.handle || mastodonAccount.displayName || 'Mastodon account';
              detectedChannelType = 'mastodon';
            }
          } catch (e) {
            // Not found in Mastodon either
          }
        }

        // If not found in other platforms, try Telegram
        if (!accountFound) {
          try {
            const telegramAccount = await dao.getTelegramAccount(post.accountId);
            if (telegramAccount) {
              accountFound = true;
              accountOwned = telegramAccount.userId === userId;
              accountStatus = telegramAccount.status || 'active';
              accountName = telegramAccount.botUsername || telegramAccount.channelTitle || 'Telegram channel';
              detectedChannelType = 'telegram';
            }
          } catch (e) {
            // Not found in any platform
          }
        }

        // Verify account exists and is owned by user
        if (!accountFound || !accountOwned) {
          res.status(403).json({
            code: 'ACCOUNT_NOT_FOUND',
            message: `Account "${post.accountId}" not found or not owned by user. The account may have been disconnected.`
          });
          return;
        }

        // Check account status before scheduling
        if (accountStatus !== 'active') {
          res.status(400).json({
            code: 'ACCOUNT_INACTIVE',
            message: `Account "${accountName}" (${detectedChannelType}) is ${accountStatus}. Please reconnect the account to schedule posts.`
          });
          return;
        }

        const scheduledPost = {
          id: post.id,
          userId: userId,
          accountId: post.accountId,
          accountHandle: accountName, // Store account name for All Accounts view
          channelType: detectedChannelType, // Use detected channel type for accuracy
          content: postData.content,  // Use effective content (with platform overrides applied)
          originalContent: postData.originalContent,  // Keep original for reference
          media: post.media || [], // Media array for images/videos
          reasoning: post.reasoning || '',
          confidence: post.confidence || 75,
          scheduledFor: new Date(post.scheduledFor),
          status: 'scheduled',
          topics: post.topics || [],
          embedding: post.embedding || null,
          crossPostGroupId: post.crossPostGroupId || null, // Link cross-posted content
          createdAt: new Date(),
          updatedAt: new Date()
        };

        scheduledPosts.push(scheduledPost);
      }

      // Save to Firestore
      await dao.batchCreateScheduledPosts(userId, scheduledPosts.map(post => ({
        id: post.id,
        data: post
      })));

      logger.info(`Scheduled ${scheduledPosts.length} posts for user ${userId}`);

      // Track scheduling activity
      try {
        // Tracking only, no model calls
        const aiService = new AIAnalysisService({ requireModel: false });
        await aiService.trackUserActivity(userId, dao, 'posts_scheduled', {
          count: scheduledPosts.length,
          timestamp: new Date()
        });
      } catch (trackingError) {
        logger.warn('Failed to track scheduling activity:', trackingError);
      }

      // Build response with information about skipped posts
      const response: any = {
        message: scheduledPosts.length === posts.length
          ? 'All posts scheduled successfully'
          : 'Some posts scheduled (others skipped due to platform limits)',
        count: scheduledPosts.length,
        posts: scheduledPosts.map(p => ({
          id: p.id,
          content: p.content,
          channelType: p.channelType,
          scheduledFor: p.scheduledFor.toISOString(),
          status: p.status
        }))
      };

      // Include skipped posts info if any were skipped
      if (validationResult.invalidPosts.length > 0) {
        response.skippedPosts = validationResult.invalidPosts.map(p => ({
          postId: p.postId,
          accountId: p.accountId,
          violations: p.violations,
        }));
        response.platformSummary = validationResult.platformSummary;
      }

      res.json(response);

    } catch (error) {
      logger.error('Schedule posts error:', error);
      res.status(500).json({ code: 'SCHEDULE_FAILED', message: 'Failed to schedule posts' });
    }
  });

  // POST /posts/publish-now - Immediately publish a post (bypass scheduler)
  // Use this instead of scheduling with a past/current time to avoid 2-minute wait
  router.post('/publish-now', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { content, accountId, channelType = 'threads', media = [], platformContent, engagementPrediction } = req.body;

      logger.info('POST /posts/publish-now called:', {
        userId,
        accountId,
        channelType,
        mediaCount: media?.length || 0,
        contentLength: content?.length || 0
      });
      logger.info('🚀 Step 1: Starting publish-now flow');

      // Determine effective content (support platform overrides)
      const effectiveContent = platformContent?.[channelType] ?? content ?? '';

      // Validate required fields
      const hasContent = effectiveContent && effectiveContent.trim().length > 0;
      const hasMedia = Array.isArray(media) && media.length > 0;

      if (!hasContent && !hasMedia) {
        res.status(400).json({
          code: 'INVALID_POST_DATA',
          message: 'Post must have content, media, or both'
        });
        return;
      }

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Validate against platform limits
      logger.info(`📏 Validating platform limits for channelType: ${channelType}`);
      const validationResult = validatePosts([{
        id: 'publish-now',
        accountId,
        channelType: channelType as ChannelType,
        content: effectiveContent,
        media,
      }]);
      logger.info(`📏 Validation result: allValid=${validationResult.allValid}`);

      if (!validationResult.allValid) {
        logger.info(`❌ Platform limits exceeded, returning 400`);
        res.status(400).json({
          code: 'PLATFORM_LIMITS_EXCEEDED',
          message: 'Post exceeds platform limits',
          violations: validationResult.invalidPosts[0]?.violations || [],
        });
        return;
      }

      logger.info(`✅ Platform limits validation passed`);


      // Verify account ownership
      let accountFound = false;
      let accountOwned = false;

      logger.info(`🔐 Starting account verification for channelType: ${channelType}, accountId: ${accountId}, userId: ${userId}`);

      if (channelType === 'threads') {
        const account = await dao.getThreadsAccount(accountId);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channelType === 'bluesky') {
        const account = await dao.getBlueskyAccount(accountId);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channelType === 'facebook') {
        // For Facebook, accountId format is userId_pageId
        const pageId = accountId.includes('_') ? accountId.split('_').pop() : accountId;
        const page = await dao.getFacebookPage(userId, pageId as string);
        if (page) {
          accountFound = true;
          accountOwned = true; // getFacebookPage already checks userId
        }
      } else if (channelType === 'instagram') {
        const account = await dao.getInstagramAccount(accountId);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channelType === 'mastodon') {
        const account = await dao.getMastodonAccount(accountId);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      } else if (channelType === 'telegram') {
        const account = await dao.getTelegramAccount(accountId);
        if (account) {
          accountFound = true;
          accountOwned = account.userId === userId;
        }
      }

      logger.info(`🔓 Account verification complete: accountFound=${accountFound}, accountOwned=${accountOwned}`);

      if (!accountFound || !accountOwned) {
        logger.info(`❌ Account verification FAILED - Returning 403`);
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      // Publish immediately
      const result = await publishPost(dao, {
        userId,
        accountId,
        channelType: channelType as ChannelType,
        content: effectiveContent,
        media,
      });

      if (!result.success) {
        logger.error(`❌ Publish failed:`, result.error);
        // Send Slack alert for publishing failure
        await alertPublishFailed({
          userId,
          accountId,
          channelType: channelType as string,
          error: result.error || 'Failed to publish post',
          errorCode: result.errorCode,
          isScheduled: false,
        });
        res.status(502).json({
          code: result.errorCode || 'PUBLISH_FAILED',
          message: result.error || 'Failed to publish post'
        });
        return;
      }

      // Track the published post
      await dao.trackPublishedPostActivity(userId);

      // Optionally save to scheduledPosts collection for history
      const postId = `published-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      await dao.createScheduledPost(userId, postId, {
        id: postId,
        userId,
        accountId,
        channelType,
        content: effectiveContent,
        originalContent: content,
        media,
        status: 'published',
        publishedAt: new Date(),
        channelPostId: result.postId,
        permalink: result.permalink || null,
        // Store engagement prediction for ML training data
        engagementPrediction: engagementPrediction || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      logger.info(`✅ Published immediately: ${result.postId} (permalink: ${result.permalink})`);

      res.json({
        success: true,
        message: 'Post published successfully',
        postId: result.postId,
        permalink: result.permalink,
        internalId: postId,
      });

    } catch (error: any) {
      logger.error('Publish now error:', error);
      // Send Slack alert for unexpected publish error
      const authReq = req as AuthenticatedRequest;
      const errorUserId = authReq.effectiveUserId || authReq.user?.uid;
      const { accountId: errorAccountId, channelType: errorChannelType = 'threads' } = req.body;
      await alertPublishFailed({
        userId: errorUserId || 'unknown',
        accountId: errorAccountId || 'unknown',
        channelType: errorChannelType,
        error: error?.message || 'Unexpected publish error',
        errorCode: 'UNEXPECTED_ERROR',
        isScheduled: false,
      });
      res.status(500).json({
        code: 'PUBLISH_FAILED',
        message: error?.message || 'Failed to publish post'
      });
    }
  });

  // GET /posts/scheduled - Get user's scheduled posts
  router.get('/scheduled', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, brandId } = req.query;

      logger.info('🔍 GET /posts/scheduled called [v4-BRAND]:', {
        userId: userId,
        accountId: accountId || 'NO_FILTER',
        brandId: brandId || 'NO_FILTER'
      });

      // If brandId is provided, get accounts in that brand for filtering
      let brandAccountIds: string[] = [];
      if (brandId && typeof brandId === 'string') {
        const brandSet = await dao.getBrandSet(userId, brandId);
        if (brandSet?.slots) {
          brandAccountIds = Object.values(brandSet.slots).filter((id): id is string => id !== null && id !== undefined);
          logger.info(`📦 Brand ${brandId} has ${brandAccountIds.length} accounts:`, brandAccountIds);
        }
      }

      // Get scheduled posts with optional accountId filter
      const scheduledPostsData = await dao.getUserScheduledPosts(userId, {
        orderBy: 'scheduledFor',
        orderDir: 'asc'
      });

      // Filter by specific accountId if provided (takes precedence)
      let filteredPosts = accountId
        ? scheduledPostsData.filter(p => p.accountId === accountId)
        : scheduledPostsData;

      let posts = filteredPosts.map(data => {

        return {
          id: data.id,
          content: data.content,
          media: data.media || [], // Include media array for image previews
          reasoning: data.reasoning,
          confidence: data.confidence,
          scheduledFor: toIso(data.scheduledFor),
          status: data.status,
          accountId: data.accountId,
          accountHandle: data.accountHandle || null, // Account name for All Accounts view
          channelType: data.channelType || 'threads', // Default to 'threads' for backward compatibility
          publishedAt: toIso(data.publishedAt),
          channelPostId: data.channelPostId, // Multi-channel post ID
          threadsPostId: data.threadsPostId, // Backward compatibility for Threads
          permalink: data.permalink,
          failureReason: data.failureReason,
          crossPostGroupId: data.crossPostGroupId || null, // Cross-post group ID
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt)
        };
      });

      // Handle filtering by accountId or brandId
      if (accountId) {
        // accountId filter already applied via Firestore where clause
        logger.info(`Retrieved ${posts.length} posts for account ${accountId}`);
      } else if (brandAccountIds.length > 0) {
        // Filter by all accounts in the brand
        posts = posts.filter(post => post.accountId && brandAccountIds.includes(post.accountId));
        logger.info(`Filtered to ${posts.length} posts for brand with ${brandAccountIds.length} accounts`);
      } else {
        // When no filter is specified, return all posts
        logger.info(`Retrieved ${posts.length} scheduled posts for user ${userId} (no account filter)`);
      }

      // Enrich posts with accountHandle if missing (backward compatibility)
      // Get unique accountIds that need lookup
      const accountIdsNeedingLookup = [...new Set(
        posts.filter(p => p.accountId && !p.accountHandle).map(p => p.accountId)
      )];

      if (accountIdsNeedingLookup.length > 0) {
        logger.info(`Looking up account names for ${accountIdsNeedingLookup.length} accounts`);
        const accountNameMap: Record<string, string> = {};

        // Look up accounts in parallel
        await Promise.all(accountIdsNeedingLookup.map(async (accId) => {
          try {
            // Try Threads first
            const threadsAccount = await dao.getThreadsAccount(accId);
            if (threadsAccount) {
              accountNameMap[accId] = threadsAccount.handle || threadsAccount.displayName || 'Threads account';
              return;
            }
            // Try Bluesky
            const blueskyAccount = await dao.getBlueskyAccount(accId);
            if (blueskyAccount) {
              accountNameMap[accId] = blueskyAccount.handle || 'Bluesky account';
              return;
            }
            // Try Facebook
            const facebookPage = await dao.getFacebookPage(userId as string, accId);
            if (facebookPage) {
              accountNameMap[accId] = facebookPage.name || 'Facebook page';
              return;
            }
            // Try Mastodon
            const mastodonAccount = await dao.getMastodonAccount(accId);
            if (mastodonAccount) {
              accountNameMap[accId] = mastodonAccount.handle || mastodonAccount.displayName || 'Mastodon account';
              return;
            }
            // Try Telegram
            const telegramAccount = await dao.getTelegramAccount(accId);
            if (telegramAccount) {
              accountNameMap[accId] = telegramAccount.botUsername || telegramAccount.channelTitle || 'Telegram channel';
              return;
            }
          } catch (e) {
            logger.warn(`Failed to look up account ${accId}:`, e);
          }
        }));

        // Apply account names to posts
        posts = posts.map(post => ({
          ...post,
          accountHandle: post.accountHandle || accountNameMap[post.accountId] || null
        }));
      }

      res.json({ posts });

    } catch (error) {
      logger.error('Get scheduled posts error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch scheduled posts' });
    }
  });

  // PATCH /posts/scheduled/bulk - Bulk update multiple scheduled posts
  // Must be declared before /scheduled/:postId, or the param route would capture "bulk"
  router.patch('/scheduled/bulk', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { postIds, updates } = req.body;

      logger.info('PATCH /posts/scheduled/bulk called:', { userId, postCount: postIds?.length });

      if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
        res.status(400).json({ code: 'MISSING_POST_IDS', message: 'Post IDs array is required' });
        return;
      }

      if (postIds.length > 50) {
        res.status(400).json({ code: 'TOO_MANY_POSTS', message: 'Maximum 50 posts can be updated at once' });
        return;
      }

      if (!updates || typeof updates !== 'object') {
        res.status(400).json({ code: 'MISSING_UPDATES', message: 'Updates object is required' });
        return;
      }

      // Prepare updates
      const allowedUpdates = ['content', 'scheduledFor', 'status'];
      const updateData: any = { updatedAt: new Date() };

      for (const key of allowedUpdates) {
        if (key in updates) {
          if (key === 'scheduledFor') {
            updateData[key] = new Date(updates[key]);
          } else {
            updateData[key] = updates[key];
          }
        }
      }

      // Bulk update posts using DAO method
      const { updatedCount, updatedPosts } = await dao.batchUpdateScheduledPosts(
        userId,
        postIds,
        updateData
      );

      if (updatedCount === 0) {
        res.status(404).json({ code: 'NO_POSTS_FOUND', message: 'None of the specified posts were found' });
        return;
      }

      logger.info(`Bulk updated ${updatedCount} scheduled posts for user ${userId}`);

      res.json({
        message: `Successfully updated ${updatedCount} posts`,
        updated: updatedCount,
        posts: updatedPosts,
      });

    } catch (error) {
      logger.error('Bulk update scheduled posts error:', error);
      res.status(500).json({ code: 'BULK_UPDATE_FAILED', message: 'Failed to bulk update scheduled posts' });
    }
  });

  // PATCH /posts/scheduled/:postId - Update a scheduled post
  router.patch('/scheduled/:postId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { postId } = req.params;
      const updates = req.body;

      logger.info('PATCH /posts/scheduled/:postId called:', { userId: userId, postId });

      if (!postId) {
        res.status(400).json({ code: 'MISSING_POST_ID', message: 'Post ID is required' });
        return;
      }

      const post = await dao.getScheduledPost(userId, postId);
      if (!post.exists) {
        res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Scheduled post not found' });
        return;
      }

      // Prepare updates
      const allowedUpdates = ['content', 'scheduledFor', 'status'];
      const updateData: any = { updatedAt: new Date() };

      for (const key of allowedUpdates) {
        if (key in updates) {
          if (key === 'scheduledFor') {
            updateData[key] = new Date(updates[key]);
          } else {
            updateData[key] = updates[key];
          }
        }
      }

      await dao.updateScheduledPost(userId, postId, updateData);

      logger.info(`Updated scheduled post ${postId} for user ${userId}`);

      res.json({ message: 'Post updated successfully' });

    } catch (error) {
      logger.error('Update scheduled post error:', error);
      res.status(500).json({ code: 'UPDATE_FAILED', message: 'Failed to update scheduled post' });
    }
  });

  // DELETE /posts/generated/:postId - Delete a generated post
  router.delete('/generated/:postId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { postId } = req.params;

      logger.info('DELETE /posts/generated/:postId called:', { userId, postId });

      if (!postId) {
        res.status(400).json({ code: 'MISSING_POST_ID', message: 'Post ID is required' });
        return;
      }

      const post = await dao.getGeneratedPost(userId, postId);
      if (!post.exists) {
        res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Generated post not found' });
        return;
      }

      await dao.deleteGeneratedPost(userId, postId);

      logger.info(`Deleted generated post ${postId} for user ${userId}`);

      res.json({ message: 'Post deleted successfully' });

    } catch (error) {
      logger.error('Delete generated post error:', error);
      res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to delete generated post' });
    }
  });

  // DELETE /posts/scheduled/:postId - Delete a scheduled post
  router.delete('/scheduled/:postId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { postId } = req.params;

      logger.info('DELETE /posts/scheduled/:postId called:', { userId: userId, postId });

      if (!postId) {
        res.status(400).json({ code: 'MISSING_POST_ID', message: 'Post ID is required' });
        return;
      }

      const post = await dao.getScheduledPost(userId, postId);
      if (!post.exists) {
        res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Scheduled post not found' });
        return;
      }

      await dao.deleteScheduledPost(userId, postId);

      logger.info(`Deleted scheduled post ${postId} for user ${userId}`);

      res.json({ message: 'Post deleted successfully' });

    } catch (error) {
      logger.error('Delete scheduled post error:', error);
      res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to delete scheduled post' });
    }
  });

  // GET /posts/platform-limits - Get platform character/media limits
  // Returns limits for all supported platforms so frontend can validate before scheduling
  router.get('/platform-limits', requireAuth, async (req, res): Promise<void> => {
    try {
      const limits = getAllPlatformLimits();

      res.json({
        platforms: Object.values(limits).map(limit => ({
          channelType: limit.channelType,
          name: limit.name,
          charLimit: limit.charLimit,
          maxImages: limit.maxImages,
          maxImageSizeBytes: limit.maxImageSizeBytes,
          supportsVideo: limit.supportsVideo,
          supportsLinks: limit.supportsLinks,
          requiresMedia: limit.requiresMedia || false,
        })),
      });
    } catch (error) {
      logger.error('Get platform limits error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch platform limits' });
    }
  });

  // POST /posts/validate - Validate posts against platform limits without scheduling
  // Useful for frontend to check posts before attempting to schedule
  // Supports platformContent overrides for per-platform content
  router.post('/validate', requireAuth, async (req, res): Promise<void> => {
    try {
      const { posts } = req.body;

      if (!posts || !Array.isArray(posts) || posts.length === 0) {
        res.status(400).json({
          code: 'INVALID_POSTS',
          message: 'Posts array is required and must not be empty'
        });
        return;
      }

      // Validate each post against platform limits (with platformContent support)
      const postsToValidate = posts.map((post, i) => {
        const channelType = (post.channelType || 'threads') as ChannelType;
        // Use platform-specific content if available
        const effectiveContent = post.platformContent?.[channelType] ?? post.content ?? '';

        return {
          id: post.id || `post_${i}`,
          accountId: post.accountId,
          channelType,
          content: effectiveContent,
          media: post.media,
        };
      });

      const validationResult = validatePosts(postsToValidate);

      res.json({
        allValid: validationResult.allValid,
        validPosts: validationResult.validPosts.map(p => ({
          postId: p.postId,
          accountId: p.accountId,
        })),
        invalidPosts: validationResult.invalidPosts.map(p => ({
          postId: p.postId,
          accountId: p.accountId,
          violations: p.violations,
        })),
        platformSummary: validationResult.platformSummary,
      });
    } catch (error) {
      logger.error('Validate posts error:', error);
      res.status(500).json({ code: 'VALIDATION_FAILED', message: 'Failed to validate posts' });
    }
  });

  // POST /posts/queue/pause - Pause the user's publishing queue
  // While paused, scheduled posts will not be published by the scheduler
  router.post('/queue/pause', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      logger.info('POST /posts/queue/pause called:', { userId });

      // Store pause state in user settings
      await dao.setQueuePaused(userId, true);

      logger.info(`⏸️ Queue paused for user ${userId}`);

      res.json({
        success: true,
        message: 'Publishing queue paused',
        paused: true,
        pausedAt: new Date().toISOString(),
      });

    } catch (error) {
      logger.error('Pause queue error:', error);
      res.status(500).json({ code: 'PAUSE_FAILED', message: 'Failed to pause queue' });
    }
  });

  // POST /posts/queue/resume - Resume the user's publishing queue
  // Scheduled posts will resume publishing on the next scheduler run
  router.post('/queue/resume', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      logger.info('POST /posts/queue/resume called:', { userId });

      // Update pause state
      await dao.setQueuePaused(userId, false);

      logger.info(`▶️ Queue resumed for user ${userId}`);

      res.json({
        success: true,
        message: 'Publishing queue resumed',
        paused: false,
        resumedAt: new Date().toISOString(),
      });

    } catch (error) {
      logger.error('Resume queue error:', error);
      res.status(500).json({ code: 'RESUME_FAILED', message: 'Failed to resume queue' });
    }
  });

  // GET /posts/queue/status - Get the current queue status (paused/active)
  router.get('/queue/status', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const queueStatus = await dao.getQueueStatus(userId);

      res.json({
        paused: queueStatus.paused,
        pausedAt: queueStatus.pausedAt?.toISOString() || null,
        resumedAt: queueStatus.resumedAt?.toISOString() || null,
        pendingPostsCount: queueStatus.pendingPostsCount,
      });

    } catch (error) {
      logger.error('Get queue status error:', error);
      res.status(500).json({ code: 'STATUS_FAILED', message: 'Failed to get queue status' });
    }
  });

  // POST /posts/validate-cross-platform - Validate single content against multiple platforms
  // Returns which platforms pass/fail with truncation suggestions for each
  // Use this when cross-posting the same content to multiple platforms
  router.post('/validate-cross-platform', requireAuth, async (req, res): Promise<void> => {
    try {
      const { content, platforms, media, platformContent } = req.body;

      if (!content && !platformContent) {
        res.status(400).json({
          code: 'INVALID_CONTENT',
          message: 'content or platformContent is required'
        });
        return;
      }

      if (!platforms || !Array.isArray(platforms) || platforms.length === 0) {
        res.status(400).json({
          code: 'INVALID_PLATFORMS',
          message: 'platforms array is required (e.g., ["threads", "bluesky"])'
        });
        return;
      }

      // Validate shared content against all platforms
      const sharedResult = validateContentForPlatforms(
        content || '',
        platforms as ChannelType[],
        media
      );

      // If platformContent overrides provided, validate those too
      const platformResults: Record<string, any> = {};

      if (platformContent) {
        for (const platform of platforms) {
          const overrideContent = platformContent[platform];
          if (overrideContent !== undefined) {
            // Validate the override content for this specific platform
            const overrideResult = validateContentForPlatforms(
              overrideContent,
              [platform as ChannelType],
              media
            );
            platformResults[platform] = {
              usingOverride: true,
              overrideContent,
              ...overrideResult.platforms[platform as ChannelType],
            };
          } else {
            // Use shared content result
            platformResults[platform] = {
              usingOverride: false,
              ...sharedResult.platforms[platform as ChannelType],
            };
          }
        }
      }

      res.json({
        sharedContent: content,
        sharedContentLength: content?.length || 0,
        // Results using shared content only
        sharedContentResults: sharedResult,
        // Results using platform-specific overrides where provided
        platformResults: Object.keys(platformResults).length > 0 ? platformResults : undefined,
        // Summary: which platforms pass with their current content (shared or override)
        summary: {
          allValid: platformContent
            ? Object.values(platformResults).every((r: any) => r.valid)
            : sharedResult.allValid,
          validPlatforms: platformContent
            ? Object.entries(platformResults).filter(([_, r]: [string, any]) => r.valid).map(([p]) => p)
            : sharedResult.validPlatforms,
          invalidPlatforms: platformContent
            ? Object.entries(platformResults).filter(([_, r]: [string, any]) => !r.valid).map(([p]) => p)
            : sharedResult.invalidPlatforms,
        },
      });
    } catch (error) {
      logger.error('Cross-platform validation error:', error);
      res.status(500).json({ code: 'VALIDATION_FAILED', message: 'Failed to validate content' });
    }
  });

  return router;
}
