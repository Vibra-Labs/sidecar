import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { aiRateLimit } from '../middleware/rateLimiter';
import { requireBrandProfile } from '../middleware/brandProfile';
import { AIAnalysisService } from '../services/aiAnalysis';
import { AIClientError, generateJSON, isAIConfigured } from '../services/aiClient';
import { loadAIModelConfig, toClientOptions } from '../services/aiModelConfig';
import {
  POST_ANGLES,
  buildImageCaptionPrompt,
  buildImproveTextPrompt,
  buildSinglePostPrompt,
  calculateSimilarity,
  extractSuggestions,
  normalizePlatform,
  parseSinglePost,
  pickRandom,
  resolveMaxLength,
} from '../prompts/socialPrompts';
import { MONTHLY_CONTENT_GENERATION_LIMIT, MONTHLY_TEXT_IMPROVEMENT_LIMIT, FREE_TIER_POSTS_LIMIT } from '../config/limits';
import logger from '../utils/logger';
import { sendUsageCheckUnavailable } from '../utils/errors';

const MAX_USER_PROMPT_LENGTH = 2000;

/** Sends a consistent error for failed AI calls. Returns true when it handled the error. */
function sendAIError(res: Response, error: unknown, message: string): boolean {
  if (sendUsageCheckUnavailable(res, error)) return true;
  if (!(error instanceof AIClientError)) return false;
  if (error.status === 503) {
    res.status(503).json({ code: 'AI_SERVICE_UNAVAILABLE', message: 'AI service not configured' });
  } else {
    res.status(502).json({ code: 'AI_UPSTREAM_ERROR', message });
  }
  return true;
}

export function createAiRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

  function createUsageService(): AIAnalysisService {
    const openaiApiKey = process.env.OPENAI_API_KEY;
    return new AIAnalysisService({
      provider: openaiApiKey ? 'openai' : 'gemini',
      geminiApiKey: process.env.GEMINI_API_KEY,
      openaiApiKey,
      requireModel: false,
    });
  }

  // POST /ai/analyze-image - Write caption suggestions for an image
  router.post('/analyze-image', aiRateLimit, requireAuth, requireBrandProfile(dao), async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const {
        image, // base64 without data URL prefix
        mimeType, // e.g., 'image/png' or 'image/jpeg'
        accountId,
        maxLength = 500,
        tone,
        includeEmojis = true,
        includeHashtags = true,
        platform = 'threads'
      } = req.body || {};

      if (!image || typeof image !== 'string' || image.length < 20) {
        res.status(400).json({ code: 'INVALID_IMAGE', message: 'Missing or invalid image data' });
        return;
      }

      // Premium check (align with other AI endpoints)
      const isPremium = await dao.isPremiumUser(userId);
      if (!isPremium) {
        res.status(403).json({
          code: 'PREMIUM_REQUIRED',
          message: 'AI image analysis requires a premium subscription.'
        });
        return;
      }

      if (!isAIConfigured()) {
        res.status(503).json({ code: 'AI_SERVICE_UNAVAILABLE', message: 'AI service not configured' });
        return;
      }

      const requestedMime = typeof mimeType === 'string' ? mimeType : '';
      const imgMime = allowedTypes.has(requestedMime) ? requestedMime : 'image/jpeg';
      const dataUrl = `data:${imgMime};base64,${image}`;

      const platformKey = normalizePlatform(platform);
      const maxChars = resolveMaxLength(maxLength, platformKey);
      const brandProfile = await dao.getBrandProfile(userId, typeof accountId === 'string' ? accountId : undefined);
      const { system, prompt } = buildImageCaptionPrompt({
        platform: platformKey,
        maxLength: maxChars,
        includeEmojis: includeEmojis !== false,
        includeHashtags: includeHashtags !== false,
        tone: typeof tone === 'string' ? tone : undefined,
        brand: brandProfile,
      });

      const modelConfig = await loadAIModelConfig(dao);
      const { data } = await generateJSON({ ...toClientOptions(modelConfig), system, prompt, imageDataUrl: dataUrl });
      const suggestions = extractSuggestions(data, 3, maxChars);

      if (!suggestions.length) {
        logger.warn('[analyze-image] Model returned no usable suggestions');
        res.status(502).json({ code: 'AI_EMPTY_RESPONSE', message: 'Could not write captions for this image. Please try again.' });
        return;
      }

      res.json({ suggestions });
    } catch (error: any) {
      logger.error('analyze-image route error:', error);
      if (sendAIError(res, error, 'Image analysis failed. Please try again.')) return;
      res.status(500).json({ code: 'ANALYZE_IMAGE_FAILED', message: 'Image analysis failed. Please try again.' });
    }
  });

  // POST /ai/generate-single-post - Generate a single post from brand profile only
  // This endpoint charges 1 post credit and uses ONLY the brand profile (not full analysis)
  router.post('/generate-single-post', aiRateLimit, requireAuth, requireBrandProfile(dao), async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const {
        accountId,
        prompt: userPrompt, // Optional request from the user ("post about our new menu")
        maxLength = 500,
        tone,
        includeEmojis = true,
        includeHashtags = true,
        platform = 'threads'
      } = req.body || {};

      if (userPrompt !== undefined && userPrompt !== null && typeof userPrompt !== 'string') {
        res.status(400).json({ code: 'INVALID_PROMPT', message: 'prompt must be a string' });
        return;
      }
      if (typeof userPrompt === 'string' && userPrompt.length > MAX_USER_PROMPT_LENGTH) {
        res.status(400).json({ code: 'PROMPT_TOO_LONG', message: `Prompt must be under ${MAX_USER_PROMPT_LENGTH} characters` });
        return;
      }

      // Check premium status and free tier usage
      const isPremium = await dao.isPremiumUser(userId);

      let isFreeTierUsage = false;
      if (!isPremium) {
        // Check free tier content generation limit (requesting 1 post)
        const freeTierCheck = await dao.canUseFreeTierContentGeneration(userId, 1);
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

      if (!isAIConfigured()) {
        res.status(503).json({ code: 'AI_SERVICE_UNAVAILABLE', message: 'AI service not configured' });
        return;
      }

      // Get billing period for premium users
      const billingPeriod = isPremium ? await dao.getUserBillingPeriod(userId) : null;
      const billingPeriodEnd = billingPeriod?.periodEnd || undefined;

      // For premium users, check billing period usage limit
      if (isPremium) {
        const usageCheck = await createUsageService().checkContentGenerationLimit(userId, dao, 1, billingPeriodEnd);
        if (!usageCheck.allowed) {
          res.status(429).json({
            code: 'CONTENT_LIMIT_EXCEEDED',
            message: `Content generation limit exceeded. You have ${usageCheck.remaining} posts remaining.`,
            remaining: usageCheck.remaining,
            limit: usageCheck.limit,
            requested: 1
          });
          return;
        }
      }

      // Get brand profile for context - require account-specific profile, no fallback
      const brandProfile = await dao.getBrandProfile(userId, accountId, false); // false = don't use fallback
      if (!brandProfile) {
        res.status(400).json({
          code: 'BRAND_PROFILE_REQUIRED',
          message: 'Please set up a brand profile for this account in Settings before generating AI content.'
        });
        return;
      }

      // Without a user request, vary the angle and topic so repeated clicks don't produce the same post.
      const trimmedRequest = typeof userPrompt === 'string' ? userPrompt.trim() : '';
      const topics = brandProfile.contentPillars?.length ? brandProfile.contentPillars : (brandProfile.topicsToFocus || []);
      const platformKey = normalizePlatform(platform);
      const maxChars = resolveMaxLength(maxLength, platformKey);

      const { system, prompt } = buildSinglePostPrompt({
        brand: brandProfile,
        platform: platformKey,
        maxLength: maxChars,
        includeEmojis: includeEmojis !== false,
        includeHashtags: includeHashtags !== false,
        toneOverride: typeof tone === 'string' && tone ? tone : undefined,
        userRequest: trimmedRequest || undefined,
        angle: trimmedRequest ? undefined : pickRandom(POST_ANGLES),
        focusTopic: trimmedRequest ? undefined : pickRandom(topics),
      });

      const modelConfig = await loadAIModelConfig(dao);
      const { data } = await generateJSON({ ...toClientOptions(modelConfig), system, prompt });
      const generatedPost = parseSinglePost(data, maxChars);

      if (!generatedPost) {
        logger.warn('[generate-single-post] Model returned no usable post');
        res.status(502).json({ code: 'GENERATION_FAILED', message: 'Failed to generate post content. Please try again.' });
        return;
      }

      // Deduct 1 post credit
      const isImpersonating = authReq.isImpersonating || false;
      if (!isImpersonating) {
        if (isFreeTierUsage) {
          await dao.incrementFreeTierContentGeneration(userId, 1);
          logger.info(`[FreeTier] Used 1 free post for single AI generation, user ${userId}`);
        } else {
          await createUsageService().incrementContentGenerationUsage(userId, dao, 1, billingPeriodEnd);
          logger.info(`[Usage] Incremented content generation by 1 for user ${userId}`);
        }
      }

      // Get updated usage info
      let postsRemaining = 0;
      let contentLimit: number = MONTHLY_CONTENT_GENERATION_LIMIT;
      if (isFreeTierUsage && !isImpersonating) {
        const freeTierUsage = await dao.getFreeTierUsage(userId);
        postsRemaining = freeTierUsage.postsRemaining;
        contentLimit = FREE_TIER_POSTS_LIMIT;
      } else if (isPremium) {
        // Informational only: the post was already generated, so don't fail the request
        try {
          const usageCheck = await createUsageService().checkContentGenerationLimit(userId, dao, 0, billingPeriodEnd);
          postsRemaining = usageCheck.remaining;
          contentLimit = usageCheck.limit;
        } catch (usageError) {
          logger.error('Failed to read remaining content usage:', usageError);
        }
      }

      res.json({
        post: generatedPost,
        metadata: {
          postsRemaining,
          contentLimit,
          billingPeriodEnd: billingPeriodEnd?.toISOString() || null,
          isFreeTier: isFreeTierUsage,
        }
      });
    } catch (error: any) {
      logger.error('generate-single-post route error:', error);
      if (sendAIError(res, error, 'Failed to generate post. Please try again.')) return;
      res.status(500).json({ code: 'GENERATE_POST_FAILED', message: 'Failed to generate post. Please try again.' });
    }
  });

  // POST /ai/improve-text - Improve/rewrite existing text
  // Free tier: 10/month, Premium: 2000/month (safety cap)
  // Uses atomic reserve pattern to prevent race conditions
  router.post('/improve-text', aiRateLimit, requireAuth, async (req, res): Promise<void> => {
    const authReq = (req as AuthenticatedRequest);
    const userId = authReq.effectiveUserId || authReq.user.uid;
    const isImpersonating = authReq.isImpersonating || false;

    // Track reservation state for rollback
    let reservationMade = false;
    let isFreeTierUsage = false;
    let billingPeriodEnd: Date | undefined;
    let aiService: AIAnalysisService | null = null;

    try {
      const {
        originalText,
        improvements = ['engagement', 'clarity', 'tone'],
        maxLength = 500,
        tone = 'casual',
        includeEmojis = true,
        includeHashtags = true,
        platform = 'threads'
      } = req.body || {};

      if (!originalText || typeof originalText !== 'string' || originalText.trim().length < 5) {
        res.status(400).json({ code: 'INVALID_TEXT', message: 'Please provide text to improve (at least 5 characters)' });
        return;
      }

      // Validate max text length to prevent abuse
      if (originalText.length > 5000) {
        res.status(400).json({
          code: 'TEXT_TOO_LONG',
          message: 'Text must be under 5000 characters',
          maxLength: 5000,
          providedLength: originalText.length
        });
        return;
      }

      if (!isAIConfigured()) {
        res.status(503).json({ code: 'AI_SERVICE_UNAVAILABLE', message: 'AI service not configured' });
        return;
      }

      // Check user tier and get billing period
      const isPremium = await dao.isPremiumUser(userId);
      isFreeTierUsage = !isPremium;

      if (isPremium) {
        const billingPeriod = await dao.getUserBillingPeriod(userId);
        billingPeriodEnd = billingPeriod?.periodEnd || undefined;
        aiService = createUsageService();
      }

      // ========================================
      // ATOMIC RESERVATION: Reserve slot BEFORE AI call
      // This prevents race conditions where multiple concurrent
      // requests could all pass the limit check
      // ========================================
      let improvementsRemaining = -1;
      let improvementLimit: number = MONTHLY_TEXT_IMPROVEMENT_LIMIT;

      if (!isImpersonating) {
        if (isFreeTierUsage) {
          // Free tier: atomic check-and-reserve using transaction
          const reservation = await dao.reserveFreeTierImprovement(userId);
          if (!reservation.reserved) {
            res.status(403).json({
              code: 'FREE_TIER_IMPROVEMENTS_EXHAUSTED',
              message: `You have used all 10 free text improvements this month. Upgrade to Premium for more.`,
              upgradeUrl: '/upgrade',
              remaining: 0
            });
            return;
          }
          reservationMade = true;
          improvementsRemaining = reservation.remaining;
          improvementLimit = 10;
        } else {
          // Premium: atomic check-and-reserve using transaction
          const reservation = await aiService!.reserveTextImprovement(userId, dao, billingPeriodEnd);
          if (!reservation.reserved) {
            res.status(429).json({
              code: 'IMPROVEMENT_LIMIT_EXCEEDED',
              message: `You have reached the monthly improvement limit (${MONTHLY_TEXT_IMPROVEMENT_LIMIT}). This resets with your billing period.`,
              remaining: 0,
              limit: reservation.limit,
              periodEnd: billingPeriodEnd?.toISOString()
            });
            return;
          }
          reservationMade = true;
          improvementsRemaining = reservation.remaining;
          improvementLimit = reservation.limit;
        }
      }

      // ========================================
      // AI CALL: If this fails, we roll back the reservation
      // ========================================
      const platformKey = normalizePlatform(platform);
      const maxChars = resolveMaxLength(maxLength, platformKey);
      const { system, prompt } = buildImproveTextPrompt({
        originalText,
        improvements,
        tone: typeof tone === 'string' && tone ? tone : 'casual',
        platform: platformKey,
        maxLength: maxChars,
        includeEmojis: includeEmojis !== false,
        includeHashtags: includeHashtags !== false,
      });

      const modelConfig = await loadAIModelConfig(dao);
      const { data } = await generateJSON({ ...toClientOptions(modelConfig), system, prompt });

      // Drop suggestions that are basically the original text
      const suggestions = extractSuggestions(data, 3, maxChars)
        .filter((s) => calculateSimilarity(originalText, s) < 0.85);

      if (suggestions.length === 0) {
        throw new Error('IMPROVEMENT_FAILED');
      }

      res.json({
        suggestions,
        metadata: {
          improvementsRemaining,
          improvementLimit,
          isFreeTier: isFreeTierUsage,
          billingPeriodEnd: billingPeriodEnd?.toISOString() || null,
        }
      });

    } catch (error: any) {
      // ========================================
      // ROLLBACK: Release the reservation on failure
      // ========================================
      if (reservationMade && !isImpersonating) {
        logger.info(`[Rollback] Releasing improvement reservation for user ${userId} due to error`);
        try {
          if (isFreeTierUsage) {
            await dao.releaseFreeTierImprovement(userId);
          } else if (aiService) {
            await aiService.releaseTextImprovement(userId, dao, billingPeriodEnd);
          }
        } catch (rollbackError) {
          logger.error(`[Rollback] Failed to release reservation:`, rollbackError);
        }
      }

      logger.error('improve-text route error:', error);
      if (sendAIError(res, error, 'Failed to improve text. Please try again.')) return;
      if (error?.message === 'IMPROVEMENT_FAILED') {
        res.status(502).json({ code: 'IMPROVEMENT_FAILED', message: 'Could not generate improved versions. Please try again.' });
      } else {
        res.status(500).json({ code: 'IMPROVE_TEXT_FAILED', message: 'Failed to improve text. Please try again.' });
      }
    }
  });

  return router;
}
