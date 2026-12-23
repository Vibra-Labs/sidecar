import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { AIAnalysisService } from '../services/aiAnalysis';
import { AIClientError, isAIConfigured } from '../services/aiClient';
import { AI_MODELS, resolveGeminiModel, resolveOpenAIModel } from '../config/aiModels';
import { aiRateLimit, standardRateLimit } from '../middleware/rateLimiter';
import { requireBrandProfile } from '../middleware/brandProfile';
import { MONTHLY_AI_ANALYSIS_LIMIT, MONTHLY_CONTENT_GENERATION_LIMIT, FREE_TIER_ANALYSES_LIMIT, FREE_TIER_POSTS_LIMIT } from '../config/limits';
import { alertAIGenerationFailed } from '../services/slackAlerts';
import logger from '../utils/logger';
import { sendUsageCheckUnavailable } from '../utils/errors';

interface AIModelConfig {
  provider: 'gemini' | 'openai';
  geminiModel: string;
  openaiModel: string;
}

/**
 * Admin-selected provider/models from Firestore. Stored IDs may be retired
 * (e.g. 'gpt-4o-mini', 'gemini-3-pro-preview'), so they are always resolved to a current model.
 */
export async function getAIModelConfig(dao: FirestoreDAO): Promise<AIModelConfig> {
  try {
    const data = await dao.getAiModelConfig() || {};
    return {
      provider: data.provider === 'openai' ? 'openai' : AI_MODELS.DEFAULT_PROVIDER,
      geminiModel: resolveGeminiModel(data.geminiModel),
      openaiModel: resolveOpenAIModel(data.openaiModel),
    };
  } catch (error) {
    logger.warn('Failed to load AI model config, using defaults:', error);
    return {
      provider: AI_MODELS.DEFAULT_PROVIDER,
      geminiModel: AI_MODELS.GEMINI_DEFAULT,
      openaiModel: AI_MODELS.OPENAI_DEFAULT,
    };
  }
}

function createAIService(modelConfig: AIModelConfig): AIAnalysisService {
  return new AIAnalysisService({
    provider: modelConfig.provider,
    geminiApiKey: process.env.GEMINI_API_KEY,
    openaiApiKey: process.env.OPENAI_API_KEY,
    geminiModel: modelConfig.geminiModel,
    openaiModel: modelConfig.openaiModel,
  });
}

/** True for provider outages/config problems, which should surface as 503s. */
function isAIServiceError(error: unknown): boolean {
  return error instanceof AIClientError;
}

export function createAnalysisRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // POST /analysis/ai - Generate AI analysis of user's posts
  router.post('/ai', aiRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, brandSetId } = req.body;

      logger.info('AI Analysis requested:', { userId: userId, accountId });

      if (!accountId) {
        res.status(400).json({
          code: 'MISSING_ACCOUNT_ID',
          message: 'accountId is required'
        });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const modelConfig = await getAIModelConfig(dao);

      if (!isAIConfigured()) {
        res.status(503).json({
          code: 'AI_SERVICE_UNAVAILABLE',
          message: 'AI service is currently unavailable'
        });
        return;
      }

      const aiService = createAIService(modelConfig);

      // Check premium status and free tier usage
      const isPremium = await dao.isPremiumUser(userId);

      let isFreeTierUsage = false;
      if (!isPremium) {
        // Check if user has free tier analysis available
        const freeTierCheck = await dao.canUseFreeTierAnalysis(userId);
        if (!freeTierCheck.allowed) {
          res.status(403).json({
            code: 'FREE_TIER_EXHAUSTED',
            message: freeTierCheck.message || 'You have used all your free AI analyses this month. Upgrade to Premium for more.',
            upgradeUrl: '/upgrade',
            freeTierUsed: true
          });
          return;
        }
        isFreeTierUsage = true;
      }

      // For premium users, also check billing period usage limits
      const billingPeriod = isPremium ? await dao.getUserBillingPeriod(userId) : null;
      const billingPeriodEnd = billingPeriod?.periodEnd || undefined;

      if (isPremium) {
        const usageCheck = await aiService.checkUsageLimit(userId, dao, 'analysis', 1, billingPeriodEnd);
        if (!usageCheck.allowed) {
          res.status(429).json({
            code: 'USAGE_LIMIT_EXCEEDED',
            message: `AI analysis limit reached (${usageCheck.limit} analyses). Limit resets at end of billing period.`,
            remaining: usageCheck.remaining,
            limit: usageCheck.limit
          });
          return;
        }
      }

      // Get user's posts
      let posts = await dao.getThreadsPosts(accountId, 100);
      
      // If no posts, try to sync first
      if (posts.length === 0) {
        logger.info('No posts found, attempting to sync...');
        try {
          // This would trigger a sync operation
          // For now, we'll return an error asking user to sync first
          res.status(400).json({ 
            code: 'NO_POSTS_FOUND', 
            message: 'No posts found for analysis. Please sync your posts first from the Dashboard.',
            action: 'sync_required'
          });
          return;
        } catch (syncError) {
          logger.error('Sync failed:', syncError);
          res.status(400).json({ 
            code: 'NO_POSTS_FOUND', 
            message: 'No posts found for analysis. Please sync your posts first from the Dashboard.',
            action: 'sync_required'
          });
          return;
        }
      }

      logger.info(`Analyzing ${posts.length} posts for user ${userId}, isFreeTier: ${isFreeTierUsage}`);

      // Generate AI analysis
      const analysis = await aiService.generateAnalysis(posts, userId, {
        handle: account.handle,
        displayName: account.displayName
      }, dao);

      // Skip usage tracking when impersonating (admin troubleshooting should be free)
      const isImpersonating = authReq.isImpersonating || false;
      if (!isImpersonating) {
        if (isFreeTierUsage) {
          await dao.incrementFreeTierAnalysis(userId);
          logger.info(`[FreeTier] Used free analysis for user ${userId}`);
        } else {
          await aiService.incrementUsage(userId, dao, 'analysis', 1, billingPeriodEnd);
          logger.info(`[Usage] Incremented analysis count for user ${userId}`);
        }
      } else {
        logger.info(`[Impersonation] Skipping usage increment for admin troubleshooting`);
      }

      // Get updated usage info for response
      let usageRemaining = 0;
      let periodLimit = 12; // Premium limit
      if (isFreeTierUsage) {
        const freeTierUsage = await dao.getFreeTierUsage(userId);
        usageRemaining = freeTierUsage.analysesRemaining;
        periodLimit = FREE_TIER_ANALYSES_LIMIT; // Free tier monthly limit
      } else if (isPremium) {
        // Informational only: the analysis already succeeded, so don't fail the request
        try {
          const usageCheck = await aiService.checkUsageLimit(userId, dao, 'analysis', 0, billingPeriodEnd);
          usageRemaining = usageCheck.remaining;
          periodLimit = usageCheck.limit;
        } catch (usageError) {
          logger.error('Failed to read remaining analysis usage:', usageError);
        }
      }

      // Store the analysis result
      const analysisDoc = {
        userId: userId,
        accountId,
        brandSetId: brandSetId || null,
        analysis,
        createdAt: new Date(),
        postsAnalyzed: posts.length,
        usageRemaining,
        isFreeTierUsage,
        isImpersonationTest: isImpersonating
      };

      await dao.addAiAnalysisResult(userId, analysisDoc);

      res.json({
        analysis,
        metadata: {
          postsAnalyzed: posts.length,
          usageRemaining,
          periodLimit,
          billingPeriodEnd: billingPeriodEnd?.toISOString() || null,
          isFreeTier: isFreeTierUsage,
          generatedAt: new Date().toISOString(),
          isImpersonationTest: isImpersonating
        }
      });

    } catch (error: any) {
      logger.error('AI Analysis error:', error);
      if (sendUsageCheckUnavailable(res, error)) return;
      
      const errorMessage = error?.message || 'Unknown error';
      
      if (isAIServiceError(error)) {
        res.status(503).json({ 
          code: 'AI_SERVICE_ERROR', 
          message: 'AI analysis service is temporarily unavailable. Please try again later.' 
        });
      } else if (errorMessage.includes('No posts available')) {
        res.status(400).json({ 
          code: 'NO_POSTS_FOR_ANALYSIS', 
          message: errorMessage,
          action: 'sync_required'
        });
      } else {
        res.status(500).json({ 
          code: 'ANALYSIS_FAILED', 
          message: 'Failed to generate AI analysis. Please try again.' 
        });
      }
    }
  });

  // GET /analysis/usage - Check current usage limits
  router.get('/usage', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const modelConfig = await getAIModelConfig(dao);

      if (!isAIConfigured()) {
        res.json({
          available: false,
          reason: 'AI service not configured',
          remaining: 0,
          limit: 12
        });
        return;
      }

      // Check if user is premium
      const isPremium = await dao.isPremiumUser(userId);

      if (!isPremium) {
        // Return free tier usage info
        const freeTierUsage = await dao.getFreeTierUsage(userId);

        res.json({
          available: true,
          isPremium: false,
          isFreeTier: true,
          analysis: {
            allowed: !freeTierUsage.hasUsedFreeAnalysis,
            remaining: freeTierUsage.analysesRemaining,
            limit: FREE_TIER_ANALYSES_LIMIT,
            isLifetime: false,
            isMonthly: true
          },
          contentGeneration: {
            allowed: !freeTierUsage.hasUsedAllFreePosts,
            remaining: freeTierUsage.postsRemaining,
            limit: FREE_TIER_POSTS_LIMIT,
            isLifetime: false,
            isMonthly: true
          },
          freeTier: {
            analysesUsed: freeTierUsage.analysesUsed,
            postsGenerated: freeTierUsage.postsGenerated,
            analysesRemaining: freeTierUsage.analysesRemaining,
            postsRemaining: freeTierUsage.postsRemaining,
            analysesLimit: FREE_TIER_ANALYSES_LIMIT,
            postsLimit: FREE_TIER_POSTS_LIMIT,
            resetsMonthly: true
          },
          upgradeInfo: {
            plan: 'professional',
            price: '$15/month',
            features: [
              `${MONTHLY_AI_ANALYSIS_LIMIT} AI analyses per month`,
              `${MONTHLY_CONTENT_GENERATION_LIMIT} generated posts per month`,
              'Advanced analytics',
              'Content scheduling',
              'Priority support'
            ]
          }
        });
        return;
      }

      const aiService = createAIService(modelConfig);

      // Get user's billing period for accurate tracking
      const billingPeriod = await dao.getUserBillingPeriod(userId);
      const billingPeriodEnd = billingPeriod.periodEnd || undefined;

      const [analysisUsageCheck, contentUsageCheck] = await Promise.all([
        aiService.checkUsageLimit(userId, dao, 'analysis', 0, billingPeriodEnd),
        aiService.checkContentGenerationLimit(userId, dao, 0, billingPeriodEnd)
      ]);

      res.json({
        available: true,
        isPremium: true,
        isFreeTier: false,
        analysis: {
          allowed: analysisUsageCheck.allowed,
          remaining: analysisUsageCheck.remaining,
          used: analysisUsageCheck.used,
          limit: analysisUsageCheck.limit
        },
        contentGeneration: {
          allowed: contentUsageCheck.allowed,
          remaining: contentUsageCheck.remaining,
          used: contentUsageCheck.used,
          limit: contentUsageCheck.limit
        },
        billingPeriod: {
          periodStart: billingPeriod.periodStart?.toISOString() || null,
          periodEnd: billingPeriod.periodEnd?.toISOString() || null
        },
        subscription: {
          plan: 'professional',
          price: '$15/month',
          features: [
            `${MONTHLY_AI_ANALYSIS_LIMIT} AI analyses per billing period`,
            `${MONTHLY_CONTENT_GENERATION_LIMIT} generated posts per billing period`,
            'Advanced analytics',
            'Content scheduling',
            'Priority support'
          ]
        }
      });

    } catch (error: any) {
      logger.error('Usage check error:', error);
      if (sendUsageCheckUnavailable(res, error)) return;
      res.status(500).json({ 
        code: 'USAGE_CHECK_FAILED', 
        message: 'Failed to check usage limits' 
      });
    }
  });

  // GET /analysis/history - Get past analysis results
  router.get('/history', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);

      const historyDocs = await dao.getAiAnalysisHistory(userId, limit);

      const results = historyDocs.map(data => {
        return {
          id: data.id,
          analysis: data.analysis,
          createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
          postsAnalyzed: data.postsAnalyzed,
          accountId: data.accountId
        };
      });

      res.json({ history: results });

    } catch (error: any) {
      logger.error('Analysis history error:', error);
      res.status(500).json({ 
        code: 'HISTORY_FETCH_FAILED', 
        message: 'Failed to fetch analysis history' 
      });
    }
  });

  // POST /analysis/cold-start - Generate content for users with no posts
  router.post('/cold-start', aiRateLimit, requireAuth, requireBrandProfile(dao), async (req, res): Promise<void> => {
    let alertProvider: string = AI_MODELS.DEFAULT_PROVIDER;
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { preferences = {}, accountId = null } = req.body || {};
      const count = Math.min(20, Math.max(1, parseInt(req.body?.count, 10) || 5));
      // Prefer the profile the client sent (it may come from a brand set), else the stored one.
      const brandProfile = req.body?.brandProfile || await dao.getBrandProfile(userId, accountId || undefined);

      const modelConfig = await getAIModelConfig(dao);
      alertProvider = modelConfig.provider;

      if (!isAIConfigured()) {
        res.status(503).json({
          code: 'AI_SERVICE_UNAVAILABLE',
          message: 'AI service is currently unavailable'
        });
        return;
      }

      // Check premium status and free tier usage
      const isPremium = await dao.isPremiumUser(userId);

      let isFreeTierUsage = false;
      if (!isPremium) {
        // Check free tier content generation limit
        const freeTierCheck = await dao.canUseFreeTierContentGeneration(userId, count);
        if (!freeTierCheck.allowed) {
          res.status(403).json({
            code: 'FREE_TIER_CONTENT_EXHAUSTED',
            message: freeTierCheck.message || 'You have used all your free AI-generated posts this month. Upgrade to Premium for more.',
            upgradeUrl: '/upgrade',
            freeTierUsed: true,
            remaining: freeTierCheck.remaining
          });
          return;
        }
        isFreeTierUsage = true;
      }

      const aiService = createAIService(modelConfig);

      // Get billing period for premium users
      const billingPeriod = isPremium ? await dao.getUserBillingPeriod(userId) : null;
      const billingPeriodEnd = billingPeriod?.periodEnd || undefined;

      // For premium users, check billing period usage limit
      if (isPremium) {
        const usageCheck = await aiService.checkContentGenerationLimit(userId, dao, count, billingPeriodEnd);
        if (!usageCheck.allowed) {
          res.status(429).json({
            code: 'CONTENT_LIMIT_EXCEEDED',
            message: `Content generation limit exceeded (${usageCheck.limit} posts). You have ${usageCheck.remaining} remaining. Limit resets at end of billing period.`,
            remaining: usageCheck.remaining,
            limit: usageCheck.limit,
            requested: count
          });
          return;
        }
      }

      const generated = await aiService.generateColdStartContent(preferences, count, userId, dao, brandProfile, accountId);

      // Skip usage tracking when impersonating (admin troubleshooting should be free)
      const isImpersonating = authReq.isImpersonating || false;
      if (!isImpersonating) {
        if (isFreeTierUsage) {
          await dao.incrementFreeTierContentGeneration(userId, generated.length);
          logger.info(`[FreeTier] Used ${generated.length} free posts for user ${userId}`);
        } else {
          await aiService.incrementContentGenerationUsage(userId, dao, generated.length, billingPeriodEnd);
          logger.info(`[Usage] Incremented content generation count for user ${userId}`);
        }
      } else {
        logger.info(`[Impersonation] Skipping content usage increment for admin troubleshooting`);
      }

      // Get updated usage info
      let postsRemaining = 0;
      let contentLimit = 180;
      if (isFreeTierUsage && !isImpersonating) {
        const freeTierUsage = await dao.getFreeTierUsage(userId);
        postsRemaining = freeTierUsage.postsRemaining;
        contentLimit = FREE_TIER_POSTS_LIMIT;
      } else if (isPremium) {
        // Informational only: content was already generated, so don't fail the request
        try {
          const usageCheck = await aiService.checkContentGenerationLimit(userId, dao, 0, billingPeriodEnd);
          postsRemaining = usageCheck.remaining;
          contentLimit = usageCheck.limit;
        } catch (usageError) {
          logger.error('Failed to read remaining content usage:', usageError);
        }
      }

      res.json({
        generatedContent: generated,
        metadata: {
          contentGenerated: generated.length,
          postsRemaining,
          contentLimit,
          billingPeriodEnd: billingPeriodEnd?.toISOString() || null,
          isFreeTier: isFreeTierUsage,
          isImpersonationTest: isImpersonating
        }
      });
    } catch (error: any) {
      logger.error('Cold-start route error:', error);
      if (sendUsageCheckUnavailable(res, error)) return;

      const authReq = (req as AuthenticatedRequest);
      const catchUserId = authReq.effectiveUserId || authReq.user?.uid;

      // Send Slack alert for cold-start failures
      alertAIGenerationFailed({
        userId: catchUserId,
        userEmail: authReq.user?.email,
        error: error?.message || 'Failed to generate content',
        errorCode: 'COLD_START_FAILED',
        endpoint: '/analysis/cold-start',
        provider: alertProvider,
      }).catch(alertError => logger.error('Failed to send Slack alert:', alertError));

      res.status(500).json({ code: 'COLD_START_FAILED', message: error?.message || 'Failed to generate content' });
    }
  });

  // POST /analysis/ai-with-content - Generate AI analysis and content suggestions
  router.post('/ai-with-content', aiRateLimit, requireAuth, requireBrandProfile(dao), async (req, res): Promise<void> => {
    let alertProvider: string = AI_MODELS.DEFAULT_PROVIDER;
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { accountId, postCount = 5, preferences = {}, brandSetId } = req.body;

      logger.info('AI Analysis with content requested:', { userId: userId, accountId, postCount });

      if (!accountId) {
        res.status(400).json({ 
          code: 'MISSING_ACCOUNT_ID', 
          message: 'accountId is required' 
        });
        return;
      }

      if (postCount < 1 || postCount > 20) {
        res.status(400).json({
          code: 'INVALID_POST_COUNT',
          message: 'postCount must be between 1 and 20'
        });
        return;
      }

      // Verify account belongs to user
      const account = await dao.getThreadsAccount(accountId);
      if (!account || account.userId !== userId) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found or not owned by user'
        });
        return;
      }

      const modelConfig = await getAIModelConfig(dao);
      alertProvider = modelConfig.provider;

      if (!isAIConfigured()) {
        res.status(503).json({
          code: 'AI_SERVICE_UNAVAILABLE',
          message: 'AI service is currently unavailable'
        });
        return;
      }

      const aiService = createAIService(modelConfig);

      // A full analysis only runs (and only counts) when the last one is missing or older than 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const lastAnalysis = await dao.getLatestAiAnalysisByAccount(userId, accountId);
      const lastAnalysisDate: Date | null = lastAnalysis?.createdAt?.toDate?.() || null;
      const needsFullAnalysis: boolean = !lastAnalysisDate || lastAnalysisDate < thirtyDaysAgo;

      // Check premium status and free tier usage
      const isPremium = await dao.isPremiumUser(userId);

      // Get billing period for premium users
      const billingPeriod = isPremium ? await dao.getUserBillingPeriod(userId) : null;
      const billingPeriodEnd = billingPeriod?.periodEnd || undefined;

      let isFreeTierUsage = false;
      let analysisUsageCheck: { allowed: boolean; remaining: number; used?: number; limit?: number } = { allowed: true, remaining: 0 };
      let contentUsageCheck: { allowed: boolean; remaining: number; used?: number; limit?: number } = { allowed: true, remaining: 0 };

      if (!isPremium) {
        // Check free tier limits
        const [freeTierAnalysis, freeTierContent] = await Promise.all([
          dao.canUseFreeTierAnalysis(userId),
          dao.canUseFreeTierContentGeneration(userId, postCount)
        ]);

        if (!freeTierAnalysis.allowed) {
          res.status(403).json({
            code: 'FREE_TIER_EXHAUSTED',
            message: freeTierAnalysis.message || 'You have used all your free AI analyses this month. Upgrade to Premium for more.',
            upgradeUrl: '/upgrade',
            freeTierUsed: true
          });
          return;
        }

        if (!freeTierContent.allowed) {
          res.status(403).json({
            code: 'FREE_TIER_CONTENT_EXHAUSTED',
            message: freeTierContent.message || 'You have used all your free AI-generated posts this month. Upgrade to Premium for more.',
            upgradeUrl: '/upgrade',
            freeTierUsed: true,
            remaining: freeTierContent.remaining
          });
          return;
        }

        isFreeTierUsage = true;
        analysisUsageCheck = { allowed: true, remaining: freeTierAnalysis.remaining, limit: 1 };
        contentUsageCheck = { allowed: true, remaining: freeTierContent.remaining, limit: 5 };
      } else {
        // Check premium billing period usage limits (analysis only when one will run)
        [analysisUsageCheck, contentUsageCheck] = await Promise.all([
          aiService.checkUsageLimit(userId, dao, 'analysis', needsFullAnalysis ? 1 : 0, billingPeriodEnd),
          aiService.checkContentGenerationLimit(userId, dao, postCount, billingPeriodEnd)
        ]);

        if (!analysisUsageCheck.allowed) {
          res.status(429).json({
            code: 'USAGE_LIMIT_EXCEEDED',
            message: `AI analysis limit reached (${analysisUsageCheck.limit} analyses). Limit resets at end of billing period.`,
            remaining: analysisUsageCheck.remaining,
            limit: analysisUsageCheck.limit
          });
          return;
        }

        if (!contentUsageCheck.allowed) {
          res.status(429).json({
            code: 'CONTENT_LIMIT_EXCEEDED',
            message: `Content generation limit exceeded (${contentUsageCheck.limit} posts). You have ${contentUsageCheck.remaining} posts remaining. Limit resets at end of billing period.`,
            remaining: contentUsageCheck.remaining,
            limit: contentUsageCheck.limit,
            requested: postCount
          });
          return;
        }
      }

      // Prefer the profile the client sent (it may come from a brand set), else the stored one.
      const brandProfile = req.body?.brandProfile || await dao.getBrandProfile(userId, brandSetId || accountId);

      // Get user's posts
      let posts = await dao.getThreadsPosts(accountId, 100);
      
      // If no posts, try to sync first
      if (posts.length === 0) {
        logger.info('No posts found, attempting to sync...');
        res.status(400).json({ 
          code: 'NO_POSTS_FOUND', 
          message: 'No posts found for analysis. Please sync your posts first from the Dashboard.',
          action: 'sync_required'
        });
        return;
      }

      logger.info(`Generating ${postCount} content ideas for user ${userId}, isFreeTier: ${isFreeTierUsage}, needsFullAnalysis: ${needsFullAnalysis} (last: ${lastAnalysisDate?.toISOString() || 'never'})`);

      // NOTE: Historical post embedding backfill is handled automatically by autoEmbedMissingPosts()
      // during the diversity check phase in getRecentContentWithMetadata()

      let analysis = null;
      let generatedContent;

      if (needsFullAnalysis) {
        // Run both analysis and content generation (may take longer, risk of timeout)
        logger.info('Running full analysis + content generation (last analysis > 30 days)');
        const [analysisResult, contentResult] = await Promise.all([
          aiService.generateAnalysis(posts, userId, {
            handle: account.handle,
            displayName: account.displayName
          }, dao),
          aiService.generateContentSuggestions(posts, postCount, {
            handle: account.handle,
            displayName: account.displayName,
            accountId: accountId
          }, userId, dao, preferences, brandProfile)
        ]);
        analysis = analysisResult;
        generatedContent = contentResult;
      } else {
        // Skip analysis to stay under 60s Firebase Hosting timeout
        logger.info('Skipping analysis (recent analysis exists), generating content only');
        generatedContent = await aiService.generateContentSuggestions(posts, postCount, {
          handle: account.handle,
          displayName: account.displayName,
          accountId: accountId
        }, userId, dao, preferences, brandProfile);
      }

      // Skip usage tracking when impersonating (admin troubleshooting should be free)
      const isImpersonating = authReq.isImpersonating || false;
      if (!isImpersonating) {
        if (isFreeTierUsage) {
          await Promise.all([
            dao.incrementFreeTierAnalysis(userId),
            dao.incrementFreeTierContentGeneration(userId, generatedContent.length)
          ]);
          logger.info(`[FreeTier] Used free analysis and ${generatedContent.length} posts for user ${userId}`);
        } else {
          await Promise.all([
            analysis ? aiService.incrementUsage(userId, dao, 'analysis', 1, billingPeriodEnd) : Promise.resolve(),
            aiService.incrementContentGenerationUsage(userId, dao, generatedContent.length, billingPeriodEnd)
          ]);
          logger.info(`[Usage] Incremented analysis and content count for user ${userId}`);
        }
      } else {
        logger.info(`[Impersonation] Skipping usage increments for admin troubleshooting`);
      }

      // Get updated usage info for response
      let updatedAnalysisRemaining = analysisUsageCheck.remaining - (isImpersonating || !analysis ? 0 : 1);
      let updatedContentRemaining = contentUsageCheck.remaining - (isImpersonating ? 0 : generatedContent.length);
      let analysisLimit = analysisUsageCheck.limit || 12;
      let contentLimit = contentUsageCheck.limit || 180;

      if (isFreeTierUsage && !isImpersonating) {
        const freeTierUsage = await dao.getFreeTierUsage(userId);
        updatedAnalysisRemaining = freeTierUsage.analysesRemaining;
        updatedContentRemaining = freeTierUsage.postsRemaining;
        analysisLimit = FREE_TIER_ANALYSES_LIMIT;
        contentLimit = FREE_TIER_POSTS_LIMIT;
      }

      // Store the analysis result
      const analysisDoc = {
        userId: userId,
        accountId,
        brandSetId: brandSetId || null,
        analysis,
        generatedContent,
        createdAt: new Date(),
        postsAnalyzed: posts.length,
        contentGenerated: generatedContent.length,
        analysisUsageRemaining: updatedAnalysisRemaining,
        contentUsageRemaining: updatedContentRemaining,
        isFreeTierUsage,
        isImpersonationTest: isImpersonating
      };

      await dao.addAiAnalysisResult(userId, analysisDoc);

      // Track content generation activity
      try {
        await aiService.trackUserActivity(userId, dao, 'posts_generated', {
          count: generatedContent.length,
          accountId,
          timestamp: new Date()
        });
      } catch (trackingError) {
        logger.warn('Failed to track content generation activity:', trackingError);
      }

      // Debug: Check if embeddings are present before sending response
      logger.debug('[DEBUG] Generated content sample before response:', {
        count: generatedContent.length,
        firstPost: {
          hasEmbedding: !!generatedContent[0]?.embedding,
          embeddingLength: generatedContent[0]?.embedding?.length,
          topics: generatedContent[0]?.topics,
          topicsCount: generatedContent[0]?.topics?.length
        }
      });

      res.json({
        analysis,
        generatedContent,
        metadata: {
          postsAnalyzed: posts.length,
          contentGenerated: generatedContent.length,
          analysisUsageRemaining: updatedAnalysisRemaining,
          contentUsageRemaining: updatedContentRemaining,
          analysisLimit,
          contentLimit,
          isFreeTier: isFreeTierUsage,
          generatedAt: new Date().toISOString(),
          isImpersonationTest: isImpersonating
        }
      });

    } catch (error: any) {
      logger.error('AI Analysis with content error:', error);
      if (sendUsageCheckUnavailable(res, error)) return;

      const errorMessage = error?.message || 'Unknown error';
      const authReq = (req as AuthenticatedRequest);
      const catchUserId = authReq.effectiveUserId || authReq.user?.uid;
      const catchAccountId = req.body?.accountId;

      // Send Slack alert for AI generation failures (don't await to avoid delaying response)
      alertAIGenerationFailed({
        userId: catchUserId,
        userEmail: authReq.user?.email,
        accountId: catchAccountId,
        error: errorMessage,
        errorCode: isAIServiceError(error) ? 'AI_SERVICE_ERROR' :
                   errorMessage.includes('No posts') ? 'NO_POSTS_FOR_ANALYSIS' : 'ANALYSIS_FAILED',
        endpoint: '/analysis/ai-with-content',
        provider: alertProvider,
      }).catch(alertError => logger.error('Failed to send Slack alert:', alertError));

      if (isAIServiceError(error)) {
        res.status(503).json({
          code: 'AI_SERVICE_ERROR',
          message: 'AI analysis service is temporarily unavailable. Please try again later.'
        });
      } else if (errorMessage.includes('No posts available')) {
        res.status(400).json({
          code: 'NO_POSTS_FOR_ANALYSIS',
          message: errorMessage,
          action: 'sync_required'
        });
      } else {
        res.status(500).json({
          code: 'ANALYSIS_FAILED',
          message: 'Failed to generate AI analysis and content. Please try again.'
        });
      }
    }
  });

  return router;
}
