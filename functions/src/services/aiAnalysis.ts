import { ThreadsPostDoc, FirestoreDAO } from '../dao/firestore';
import { MONTHLY_AI_ANALYSIS_LIMIT, MONTHLY_CONTENT_GENERATION_LIMIT, MONTHLY_TEXT_IMPROVEMENT_LIMIT } from '../config/limits';
import { AI_MODELS, estimateCostUSD, resolveGeminiModel, resolveOpenAIModel } from '../config/aiModels';
import { AIClientError, generateEmbedding, generateJSON } from './aiClient';
import { alertEmbeddingFailed } from './slackAlerts';
import logger from '../utils/logger';
import { UsageCheckUnavailableError } from '../utils/errors';
import {
  AIAnalysisResult,
  UsageRecord,
  GeneratedContent,
  ContentWithMetadata,
  SemanticSimilarityResult,
  TopicAnalysis,
  AIProvider,
  SEMANTIC_SIMILARITY_THRESHOLD,
  TOPIC_REPEAT_WINDOW_DAYS,
} from './aiAnalysis/types';
import {
  AnalysisPost,
  ColdStartPreferences,
  PromptPair,
  buildAnalysisPrompt,
  buildColdStartPrompt,
  buildContentSuggestionsPrompt,
  buildDiversityNotes,
  engagementOf,
  normalizeAnalysisResult,
  normalizeSuggestions,
} from './aiAnalysis/prompts';
import { PromptBrandProfile } from './aiAnalysis/promptKit';

// Extra drafts requested so the hard content filter can drop a few without leaving the user short.
const EXTRA_SUGGESTIONS = 2;

function toAnalysisPost(post: ThreadsPostDoc): AnalysisPost {
  return {
    text: post.text || '',
    date: post.publishedAt instanceof Date ? post.publishedAt : new Date(post.publishedAt),
    likes: post.metrics?.likes || 0,
    replies: post.metrics?.replies || 0,
    reposts: post.metrics?.reposts || 0,
    views: post.metrics?.views || 0,
  };
}

/** Re-throws AI provider errors unchanged so routes can map them to 503s. */
function rethrow(error: unknown, message: string): never {
  if (error instanceof AIClientError) throw error;
  const detail = error instanceof Error ? error.message : 'Unknown error';
  throw new Error(`${message}: ${detail}`);
}

export class AIAnalysisService {
  private readonly enabled: boolean;
  private readonly provider: AIProvider;
  private readonly model: string;

  constructor(options: {
    provider?: AIProvider;
    geminiApiKey?: string;
    openaiApiKey?: string;
    geminiModel?: string;
    openaiModel?: string;
    requireModel?: boolean;
  } = {}) {
    const { provider = AI_MODELS.DEFAULT_PROVIDER, geminiApiKey, openaiApiKey, geminiModel, openaiModel, requireModel = true } = options;

    this.enabled = Boolean(openaiApiKey || geminiApiKey);
    if (!this.enabled && requireModel) {
      throw new Error('No AI provider API key is configured');
    }

    // Use the preferred provider when its key exists; otherwise fall back to the other one (Gemini first).
    if (provider === 'openai' && openaiApiKey) {
      this.provider = 'openai';
    } else if (geminiApiKey) {
      this.provider = 'gemini';
    } else {
      this.provider = openaiApiKey ? 'openai' : 'gemini';
    }
    this.model = this.provider === 'openai' ? resolveOpenAIModel(openaiModel) : resolveGeminiModel(geminiModel);
  }

  /**
   * Sends a JSON request through aiClient and records token usage against the model that answered.
   */
  private async requestJSON(
    operation: string,
    { system, prompt }: PromptPair,
    tracking?: { userId?: string; dao?: FirestoreDAO }
  ): Promise<unknown> {
    if (!this.enabled) {
      throw new AIClientError('No AI provider is configured', 503);
    }

    const result = await generateJSON<unknown>({ system, prompt, provider: this.provider, model: this.model });

    if (tracking?.userId && tracking.dao) {
      await this.trackTokenUsage(
        tracking.userId,
        tracking.dao,
        operation,
        result.usage.inputTokens,
        result.usage.outputTokens,
        result.model
      );
    }

    return result.data;
  }

  /**
   * Generate AI analysis of user's Threads posts
   */
  async generateAnalysis(
    posts: ThreadsPostDoc[],
    userId: string,
    accountInfo?: { handle?: string; displayName?: string },
    dao?: FirestoreDAO
  ): Promise<AIAnalysisResult> {
    if (posts.length === 0) {
      throw new Error('No posts available for analysis. Please sync your posts first.');
    }

    const postsByEngagement = posts
      .slice(0, 50)
      .map(toAnalysisPost)
      .sort((a, b) => engagementOf(b) - engagementOf(a));

    try {
      const data = await this.requestJSON('analysis', buildAnalysisPrompt(postsByEngagement, accountInfo), { userId, dao });
      return normalizeAnalysisResult(data, postsByEngagement);
    } catch (error) {
      logger.error('AI Analysis error:', error);
      rethrow(error, 'Failed to generate AI analysis');
    }
  }

  /**
   * Check usage limits for AI operations
   * @param billingPeriodEnd - Optional billing period end date for tracking per billing cycle
   */
  async checkUsageLimit(userId: string, dao: FirestoreDAO, type: 'analysis' | 'content_generation' | 'text_improvement' = 'analysis', requestedCount: number = 1, billingPeriodEnd?: Date): Promise<{ allowed: boolean; remaining: number; used: number; limit: number; periodEnd?: string }> {
    // Use billing period if provided, otherwise fall back to calendar month
    const periodId = billingPeriodEnd
      ? billingPeriodEnd.toISOString().substring(0, 10) // YYYY-MM-DD
      : new Date().toISOString().substring(0, 7); // YYYY-MM (legacy)
    const documentId = `${periodId}-${type}`;
    const limit = type === 'analysis' ? MONTHLY_AI_ANALYSIS_LIMIT : type === 'content_generation' ? MONTHLY_CONTENT_GENERATION_LIMIT : MONTHLY_TEXT_IMPROVEMENT_LIMIT;

    try {
      const usageDoc = await dao.getAiUsageDoc(userId, documentId);

      if (!usageDoc.exists) {
        // First usage this billing period for this type
        await dao.setAiUsageDoc(userId, documentId, {
          userId,
          type,
          count: 0,
          lastUsed: new Date(),
          billingPeriodEnd: billingPeriodEnd || null
        });
        return { allowed: requestedCount <= limit, remaining: limit, used: 0, limit, periodEnd: periodId };
      }

      const usage = usageDoc.data as UsageRecord;
      const remainingLimit = limit - usage.count;

      if (usage.count + requestedCount > limit) {
        return { allowed: false, remaining: Math.max(0, remainingLimit), used: usage.count, limit, periodEnd: periodId };
      }

      return { allowed: true, remaining: remainingLimit - requestedCount, used: usage.count, limit, periodEnd: periodId };

    } catch (error) {
      logger.error('Error checking usage limit:', error);
      // Fail closed: never grant quota we couldn't verify. Routes return 503 "try again".
      throw new UsageCheckUnavailableError();
    }
  }

  /**
   * Check content generation usage limits
   */
  async checkContentGenerationLimit(userId: string, dao: FirestoreDAO, requestedCount: number, billingPeriodEnd?: Date): Promise<{ allowed: boolean; remaining: number; used: number; limit: number; periodEnd?: string }> {
    return this.checkUsageLimit(userId, dao, 'content_generation', requestedCount, billingPeriodEnd);
  }

  /**
   * Increment content generation usage count
   */
  async incrementContentGenerationUsage(userId: string, dao: FirestoreDAO, generatedCount: number, billingPeriodEnd?: Date): Promise<void> {
    await this.incrementUsage(userId, dao, 'content_generation', generatedCount, billingPeriodEnd);
  }

  /**
   * Check text improvement usage limits (2000/month safety cap for premium users)
   */
  async checkTextImprovementLimit(userId: string, dao: FirestoreDAO, billingPeriodEnd?: Date): Promise<{ allowed: boolean; remaining: number; used: number; limit: number; periodEnd?: string }> {
    return this.checkUsageLimit(userId, dao, 'text_improvement', 1, billingPeriodEnd);
  }

  /**
   * Increment text improvement usage count
   * @deprecated Use reserveTextImprovement for atomic check-and-increment
   */
  async incrementTextImprovementUsage(userId: string, dao: FirestoreDAO, billingPeriodEnd?: Date): Promise<void> {
    await this.incrementUsage(userId, dao, 'text_improvement', 1, billingPeriodEnd);
  }

  /**
   * Atomically reserve a premium text improvement slot using transaction
   * This prevents race conditions where multiple concurrent requests bypass limits
   */
  async reserveTextImprovement(userId: string, dao: FirestoreDAO, billingPeriodEnd?: Date): Promise<{ reserved: boolean; used: number; remaining: number; limit: number; periodEnd: string }> {
    const periodId = billingPeriodEnd
      ? billingPeriodEnd.toISOString().substring(0, 10) // YYYY-MM-DD
      : new Date().toISOString().substring(0, 7); // YYYY-MM (legacy)
    const documentId = `${periodId}-text_improvement`;
    const limit = MONTHLY_TEXT_IMPROVEMENT_LIMIT;

    try {
      const result = await dao.runAiUsageTransaction(userId, documentId, (currentData) => {
        const currentUsed = currentData?.count || 0;

        // Check limit within transaction to prevent race condition
        if (currentUsed >= limit) {
          return {
            shouldUpdate: false,
            result: { reserved: false, used: currentUsed, remaining: 0, limit, periodEnd: periodId }
          };
        }

        const newUsed = currentUsed + 1;
        return {
          shouldUpdate: true,
          updateData: {
            userId,
            type: 'text_improvement',
            count: newUsed,
            lastUsed: new Date(),
            billingPeriodEnd: billingPeriodEnd || null
          },
          result: { reserved: true, used: newUsed, remaining: limit - newUsed, limit, periodEnd: periodId }
        };
      });

      if (result.reserved) {
        logger.info(`[Premium] Reserved improvement slot for user ${userId} (${result.used}/${limit} used)`);
      }
      return result;
    } catch (error) {
      logger.error(`[Premium] Failed to reserve improvement for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Release a reserved premium text improvement slot (rollback on AI failure)
   */
  async releaseTextImprovement(userId: string, dao: FirestoreDAO, billingPeriodEnd?: Date): Promise<void> {
    const periodId = billingPeriodEnd
      ? billingPeriodEnd.toISOString().substring(0, 10)
      : new Date().toISOString().substring(0, 7);
    const documentId = `${periodId}-text_improvement`;

    try {
      await dao.runAiUsageTransaction(userId, documentId, (currentData) => {
        if (!currentData) {
          return { shouldUpdate: false, result: undefined };
        }

        const currentUsed = currentData.count || 0;
        if (currentUsed <= 0) {
          return { shouldUpdate: false, result: undefined };
        }

        return {
          shouldUpdate: true,
          updateData: {
            count: currentUsed - 1,
            lastUsed: new Date()
          },
          result: undefined
        };
      });

      logger.info(`[Premium] Released improvement slot for user ${userId} (rollback)`);
    } catch (error) {
      logger.error(`[Premium] Failed to release improvement for user ${userId}:`, error);
      // Don't throw - rollback failure shouldn't break the error flow
    }
  }

  /**
   * Increment usage count
   * @param billingPeriodEnd - Optional billing period end date for tracking per billing cycle
   */
  async incrementUsage(userId: string, dao: FirestoreDAO, type: 'analysis' | 'content_generation' | 'text_improvement' = 'analysis', count: number = 1, billingPeriodEnd?: Date): Promise<void> {
    // Use billing period if provided, otherwise fall back to calendar month
    const periodId = billingPeriodEnd
      ? billingPeriodEnd.toISOString().substring(0, 10) // YYYY-MM-DD
      : new Date().toISOString().substring(0, 7); // YYYY-MM (legacy)
    const documentId = `${periodId}-${type}`;

    try {
      const usageDoc = await dao.getAiUsageDoc(userId, documentId);

      if (usageDoc.exists) {
        await dao.updateAiUsageDoc(userId, documentId, {
          count: (usageDoc.data?.count || 0) + count,
          lastUsed: new Date()
        });
      } else {
        await dao.setAiUsageDoc(userId, documentId, {
          userId,
          type,
          count: count,
          lastUsed: new Date(),
          billingPeriodEnd: billingPeriodEnd || null
        });
      }
    } catch (error) {
      logger.error('Error incrementing usage:', error);
      // Don't throw - usage tracking shouldn't break the main flow
    }
  }

  /**
   * Track AI token usage and estimated cost for the model that actually answered.
   */
  async trackTokenUsage(userId: string, dao: FirestoreDAO, operationType: string, inputTokens: number, outputTokens: number, model: string = AI_MODELS.GEMINI_DEFAULT): Promise<void> {
    try {
      const tokenDoc = {
        userId,
        operationType,
        model,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        timestamp: new Date(),
        costEstimate: estimateCostUSD(model, inputTokens, outputTokens)
      };

      // Save to admin analytics collection
      await dao.addTokenUsageDoc(tokenDoc);

      // Also save to user's subcollection for per-user tracking
      await dao.addUserTokenUsageDoc(userId, tokenDoc);

      // Update user activity metrics
      await this.updateUserActivityMetrics(userId, dao, operationType);

      logger.info(`Token usage tracked: ${operationType} - ${inputTokens + outputTokens} tokens (${model}) for user ${userId}`);
    } catch (error) {
      logger.error('Error tracking token usage:', error);
    }
  }

  /**
   * Update user activity metrics for analytics
   */
  async updateUserActivityMetrics(userId: string, dao: FirestoreDAO, activityType: string): Promise<void> {
    try {
      const today = new Date().toISOString().split('T')[0];
      const activityDoc = await dao.getActivityMetricsDoc(userId, today);

      if (activityDoc.exists) {
        const data = activityDoc.data;
        await dao.updateActivityMetricsDoc(userId, today, {
          [`activities.${activityType}`]: (data?.activities?.[activityType] || 0) + 1,
          lastActivity: new Date(),
          totalActivities: (data?.totalActivities || 0) + 1
        });
      } else {
        await dao.setActivityMetricsDoc(userId, today, {
          userId,
          date: today,
          activities: {
            [activityType]: 1
          },
          totalActivities: 1,
          lastActivity: new Date(),
          createdAt: new Date()
        });
      }

      logger.info(`Activity tracked: ${activityType} for user ${userId} on ${today}`);
    } catch (error) {
      logger.error('Error updating user activity metrics:', error);
    }
  }

  /**
   * Track user activity (for posts, scheduling, etc.)
   */
  async trackUserActivity(userId: string, dao: FirestoreDAO, activityType: string, metadata?: any): Promise<void> {
    try {
      await this.updateUserActivityMetrics(userId, dao, activityType);

      // Also save detailed activity log
      await dao.addActivityLog(userId, {
        activityType,
        metadata: metadata || {},
        timestamp: new Date()
      });

      logger.info(`User activity tracked: ${activityType} for user ${userId}`);
    } catch (error) {
      logger.error('Error tracking user activity:', error);
    }
  }

  /**
   * Summarize the user's recent AI analyses (last 30 days) as short notes for generation prompts.
   * Scoped to the specific account to prevent cross-account profile bleeding.
   */
  async getRecentAnalysesSummary(userId: string, dao: FirestoreDAO, accountId?: string): Promise<string | null> {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const recentAnalyses = await dao.getRecentAiAnalyses(userId, thirtyDaysAgo, 3, accountId);

      const notes = recentAnalyses
        .map((data: any) => {
          const analysis = data.analysis;
          if (!analysis) return '';
          const createdAt = data.createdAt?.toDate?.() || data.createdAt;
          const date = createdAt instanceof Date ? createdAt.toISOString().split('T')[0] : String(createdAt).split('T')[0];
          const strengths = Array.isArray(analysis.strengths) ? analysis.strengths.slice(0, 2) : [];
          const recommendations = Array.isArray(analysis.recommendations) ? analysis.recommendations.slice(0, 3) : [];
          if (strengths.length === 0 && recommendations.length === 0) return '';
          return `[${date}] Working: ${strengths.join(' | ') || 'n/a'}. Recommended: ${recommendations.join(' | ') || 'n/a'}`;
        })
        .filter(Boolean);

      return notes.length > 0 ? notes.join('\n') : null;
    } catch (error) {
      logger.warn('Failed to get recent analyses summary:', error);
      return null;
    }
  }

  /**
   * Check for content diversity issues in recent posts
   */
  private async checkContentDiversity(
    userId: string,
    accountId: string,
    dao: FirestoreDAO,
    newSuggestions: GeneratedContent[],
    brandProfile?: any
  ): Promise<{ diversityScore: number; issues: string[]; warnings: string[]; topicAnalysis?: TopicAnalysis }> {
    try {
      // Get recent content from all sources (30 days, max 100 posts)
      const recentContentWithMeta = await this.getRecentContentWithMetadata(
        userId,
        accountId,
        dao,
        30 // 30 days instead of 7
      );

      const recentContent = recentContentWithMeta.map(item => item.content);
      const allContent = [...recentContent, ...newSuggestions.map(s => s.content)];

      const issues: string[] = [];
      const warnings: string[] = [];

      logger.info(`Diversity check analyzing ${recentContent.length} recent posts (30 days) + ${newSuggestions.length} new suggestions`);

      // Check 1: Repeated opening phrases (first 3 words)
      const openingPhrases: { [key: string]: number } = {};
      allContent.forEach(content => {
        const opening = content.split(' ').slice(0, 3).join(' ').toLowerCase();
        openingPhrases[opening] = (openingPhrases[opening] || 0) + 1;
      });

      Object.entries(openingPhrases).forEach(([phrase, count]) => {
        if (count > 2) {
          issues.push(`Opening phrase "${phrase}" used ${count} times`);
        }
      });

      // Check 2: Banned repetitive phrases
      const bannedPhrases = [
        'tip of the day',
        'did you know',
        'fun fact',
        'pro tip',
        'quick reminder',
        'myth-busting',
        'contrary to popular belief'
      ];

      bannedPhrases.forEach(banned => {
        const occurrences = allContent.filter(content =>
          content.toLowerCase().includes(banned)
        ).length;

        if (occurrences > 1) {
          issues.push(`Overused phrase "${banned}" found ${occurrences} times`);
        }
      });

      // Check 3: Similar post lengths (within 10 chars of each other)
      const lengths = allContent.map(c => c.length);
      const lengthClusters: { [key: string]: number } = {};
      lengths.forEach(len => {
        const bucket = Math.floor(len / 10) * 10; // Group by 10s
        lengthClusters[bucket] = (lengthClusters[bucket] || 0) + 1;
      });

      Object.entries(lengthClusters).forEach(([bucket, count]) => {
        if (count > allContent.length * 0.6) {
          warnings.push(`${count} posts have similar length (~${bucket} chars)`);
        }
      });

      // Check 4: Question diversity (based on brand profile CTA style)
      const questionCount = allContent.filter(c => c.includes('?')).length;
      const questionPercentage = (questionCount / allContent.length) * 100;

      // Determine target question percentage from brand profile
      let targetQuestionMin = 30;
      let targetQuestionMax = 60;

      if (brandProfile?.callToActionStyle) {
        switch (brandProfile.callToActionStyle) {
          case 'question-based':
            targetQuestionMin = 50;
            targetQuestionMax = 70;
            break;
          case 'direct':
            targetQuestionMin = 20;
            targetQuestionMax = 40;
            break;
          case 'subtle':
            targetQuestionMin = 30;
            targetQuestionMax = 50;
            break;
          case 'none':
            targetQuestionMin = 10;
            targetQuestionMax = 30;
            break;
          default:
            targetQuestionMin = 30;
            targetQuestionMax = 50;
        }
      }

      if (questionPercentage < targetQuestionMin) {
        warnings.push(`Only ${questionPercentage.toFixed(0)}% of posts ask questions - aim for ${targetQuestionMin}-${targetQuestionMax}% based on your brand profile`);
      } else if (questionPercentage > targetQuestionMax) {
        warnings.push(`${questionPercentage.toFixed(0)}% of posts are questions - too many, aim for ${targetQuestionMin}-${targetQuestionMax}% based on your brand profile`);
      }

      // Check 5: Structural similarity (same sentence count)
      const sentenceCounts = allContent.map(content =>
        (content.match(/[.!?]+/g) || []).length
      );
      const singleSentence = sentenceCounts.filter(c => c <= 1).length;
      const twoSentences = sentenceCounts.filter(c => c === 2).length;
      const threePlus = sentenceCounts.filter(c => c >= 3).length;

      if (singleSentence > allContent.length * 0.7) {
        warnings.push('Too many single-sentence posts - add variety');
      } else if (twoSentences > allContent.length * 0.7) {
        warnings.push('Too many two-sentence posts - add variety');
      }

      // Check 6: Semantic similarity - check if new suggestions are too similar to recent content
      // Only check if we have embeddings in recent content
      const contentWithEmbeddings = recentContentWithMeta.filter(item => item.embedding);
      if (contentWithEmbeddings.length > 0 && newSuggestions.length > 0) {
        logger.info(`Checking semantic similarity against ${contentWithEmbeddings.length} posts with embeddings`);

        for (const suggestion of newSuggestions) {
          const similarityResult = await this.checkSemanticSimilarity(
            suggestion.content,
            contentWithEmbeddings
          );

          if (similarityResult.isSimilar) {
            issues.push(
              `New post too similar (${(similarityResult.similarityScore * 100).toFixed(0)}%) to recent ${similarityResult.matchedSource} post: "${similarityResult.matchedContent?.substring(0, 50)}..."`
            );
          }
        }
      }

      // Check 7: Topic repetition analysis
      let topicAnalysis: TopicAnalysis | undefined;
      try {
        topicAnalysis = await this.analyzeTopics(recentContentWithMeta);

        if (topicAnalysis.repeatedTopics.length > 0) {
          warnings.push(
            `Overused topics in last ${TOPIC_REPEAT_WINDOW_DAYS} days: ${topicAnalysis.repeatedTopics.join(', ')}`
          );
        }

        logger.info(`Topic analysis: ${topicAnalysis.topics.length} unique topics, ${topicAnalysis.repeatedTopics.length} overused`);
      } catch (topicError) {
        logger.warn('Topic analysis failed:', topicError);
      }

      // Calculate diversity score (0-100)
      let diversityScore = 100;
      diversityScore -= issues.length * 15; // Major issues
      diversityScore -= warnings.length * 5; // Minor issues
      diversityScore = Math.max(0, Math.min(100, diversityScore));

      logger.info(`Content Diversity Check: Score ${diversityScore}/100, ${issues.length} issues, ${warnings.length} warnings`);

      return { diversityScore, issues, warnings, topicAnalysis };

    } catch (error) {
      logger.error('Diversity check failed:', error);
      // Don't fail generation if diversity check fails
      return { diversityScore: 75, issues: [], warnings: [] };
    }
  }

  /**
   * Runs the diversity check and turns its findings into prompt notes. Never throws.
   */
  private async getDiversityNotes(userId: string | undefined, accountId: string | undefined, dao: FirestoreDAO | undefined, brandProfile?: any): Promise<string> {
    if (!userId || !dao || !accountId) return '';
    try {
      const check = await this.checkContentDiversity(userId, accountId, dao, [], brandProfile);
      return buildDiversityNotes(check.issues, check.topicAnalysis);
    } catch (error) {
      logger.warn('Could not perform diversity check:', error);
      return '';
    }
  }

  /**
   * Validates, filters and trims generated drafts, then enriches them with embeddings in the background.
   */
  private finalizeSuggestions(raw: unknown, count: number): GeneratedContent[] {
    const normalized = normalizeSuggestions(raw);
    const filtered = this.filterProhibitedContent(normalized).slice(0, count);

    if (normalized.length === 0) {
      throw new Error('No content generated by AI');
    }
    if (filtered.length === 0) {
      logger.error('All generated content was filtered out due to violations');
      throw new Error('Generated content violated content guidelines. Please try again.');
    }
    if (filtered.length < Math.min(count, normalized.length)) {
      logger.info(`Content filter: ${normalized.length - filtered.length} drafts removed, ${filtered.length} kept`);
    }

    // Embeddings are only used for future diversity checks, so don't block the response.
    this.enrichContentWithMetadata(filtered).catch(err => {
      logger.error('Background embedding enrichment failed:', err);
    });

    return filtered;
  }

  /**
   * Generate AI-powered content suggestions based on user's post performance
   */
  async generateContentSuggestions(
    posts: ThreadsPostDoc[],
    count: number = 5,
    accountInfo?: { handle?: string; displayName?: string; accountId?: string },
    userId?: string,
    dao?: FirestoreDAO,
    preferences?: { focus?: string; avoid?: string },
    brandProfile?: PromptBrandProfile | null
  ): Promise<GeneratedContent[]> {
    if (posts.length === 0) {
      throw new Error('No posts available for content generation. Please sync your posts first.');
    }

    // Replies and reposts signal more interest than likes, so weight them higher when picking examples.
    const weighted = (p: AnalysisPost): number => p.likes + p.replies * 2 + p.reposts * 3;
    const sortedPosts = posts
      .slice(0, 30)
      .map(toAnalysisPost)
      .filter(p => p.text)
      .sort((a, b) => weighted(b) - weighted(a));

    const [recentAnalysisNotes, diversityNotes] = await Promise.all([
      userId && dao ? this.getRecentAnalysesSummary(userId, dao, accountInfo?.accountId) : Promise.resolve(null),
      this.getDiversityNotes(userId, accountInfo?.accountId, dao, brandProfile),
    ]);

    const promptPair = buildContentSuggestionsPrompt({
      count: count + EXTRA_SUGGESTIONS,
      topPosts: sortedPosts.slice(0, 8),
      otherPosts: sortedPosts.slice(10, 15),
      handle: accountInfo?.handle,
      brandProfile,
      recentAnalysisNotes,
      preferences,
      diversityNotes,
    });

    try {
      const data = await this.requestJSON('content_generation', promptPair, { userId, dao });
      return this.finalizeSuggestions(data, count);
    } catch (error) {
      logger.error('AI Content Generation error:', error);
      rethrow(error, 'Failed to generate content suggestions');
    }
  }

  /**
   * Filter out content that violates guidelines (dollar amounts, fabricated stories)
   * This is a HARD FILTER that catches what prompt engineering misses
   * UNIVERSAL - works across all industries
   */
  private filterProhibitedContent(content: GeneratedContent[]): GeneratedContent[] {
    return content.filter(item => {
      const text = item.content.toLowerCase();

      // ========================================
      // DOLLAR AMOUNTS (any format, any currency)
      // ========================================
      const dollarPatterns = [
        /\$/,                                    // Dollar sign
        /€|£|¥|₹/,                              // Other currency symbols
        /\d+\s*dollars?/i,                      // "15000 dollars", "2200 dollar"
        /\d+\s*cents?/i,                        // "30 cents"
        /\d+\s*euros?/i,                        // "100 euros"
        /\d+\s*pounds?/i,                       // "50 pounds"
        /\d+k\s*(dollars?|usd|eur|gbp)/i,      // "15k dollars", "10k USD"
        // Spelled-out amounts
        /(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|thousand|million|billion)\s+(hundred|thousand|million|billion)?\s*(dollars?|cents?|euros?|pounds?|bucks?)/i,
        // Price ranges
        /\d+\s*to\s*\d+\s*per\s+(square foot|sq ft|hour|unit|item)/i,  // "$10 to $20 per square foot"
        /costs?\s*(about|around|roughly)?\s*\$?\d/i,  // "costs about $50" or "cost 50"
      ];

      for (const pattern of dollarPatterns) {
        if (pattern.test(item.content)) {
          return false;
        }
      }

      // ========================================
      // FABRICATED STORIES - First Person Plural
      // ========================================
      const firstPersonPatterns = [
        // "We [action verb]"
        /\bwe (saw|worked|inspected|showed|arrived|visited|found|brought|met|helped|assisted|created|built|designed|launched|tested|analyzed|reviewed|discovered|noticed|encountered|faced|solved|fixed|implemented|developed|deployed|shipped|delivered|completed|finished)\b/i,

        // Location-based stories
        /\b(we|i) (showed up|went|traveled|drove|flew|visited|arrived at)\b/i,
        /\bshowed up to\b/i,
      ];

      for (const pattern of firstPersonPatterns) {
        if (pattern.test(item.content)) {
          return false;
        }
      }

      // ========================================
      // FABRICATED CLIENT/CUSTOMER STORIES
      // ========================================
      const clientStoryPatterns = [
        // Client/customer interactions
        /\b(a|an|the|one|my) (client|customer|customer of ours|user|subscriber|member|student|patient|buyer|purchaser|company|business|startup|enterprise|agency|brand|shop|store|restaurant|hotel|firm)\s+(asked|needed|had|wanted|called|requested|came to us|reached out|contacted|hired us|signed up|purchased|bought|told us|said|mentioned)\b/i,

        // Possessive client stories
        /\b(our|my) (client|customer|user|subscriber) (who|that|with)\b/i,
      ];

      for (const pattern of clientStoryPatterns) {
        if (pattern.test(item.content)) {
          return false;
        }
      }

      // ========================================
      // FABRICATED PROJECT STORIES & ANECDOTES
      // ========================================
      const projectStoryPatterns = [
        // Timing-based fabricated stories
        /\b(last|this) (week|month|quarter|year|monday|tuesday|wednesday|thursday|friday)\b.*\b(we|i|client|customer)\b/i,
        /\b(recently|yesterday|today)\s+(we|i|a client)\b/i,

        // Time duration stories ("waited X years", "took X months")
        /\bwaited \d+\s+(days?|weeks?|months?|years?)\b/i,
        /\btook \d+\s+(days?|weeks?|months?|years?)\b/i,
        /\b\d+\s+(days?|weeks?|months?|years?)\s+(later|ago|between|without)\b/i,

        // "Lesson learned" anecdotes
        /\blesson[s]?\s+(learned|we learned|i learned)\b/i,

        // Cost comparison stories (universal, not industry-specific)
        /\b(cost|price|estimate|quote|bill|invoice|fee|charge)\s+(was|were|came to|jumped to|totaled)\s+(\$|\d)/i,
        /\bwould have (cost|been|saved)\s+(\$|\d)/i,
        /\bsaved\s+(\$|\d)/i,
        /\binstead of\s+(\$|\d)/i,

        // Money comparisons ("versus $500", "before $2,000"); plain timeframes like "after 24 hours" are fine
        /\b(before|after)\s+\$/i,
        /\b(versus|vs\.?|compared to)\s+\$?\d/i,

        // Specific timeline anchors that suggest fabricated stories
        /\bat (year|month|day|week) \d+\b/i,  // "at year 2", "at month 3"
        /\bin (year|month|week) \d+\b/i,      // "in year 2", "in week 3"
      ];

      for (const pattern of projectStoryPatterns) {
        if (pattern.test(item.content)) {
          return false;
        }
      }

      // ========================================
      // PERCENTAGE SAVINGS CLAIMS & PERFORMANCE METRICS
      // ========================================
      const savingsPatterns = [
        /\b(saved|reduced|cut|decreased|lowered|increased|improved|boosted|grew)\s+(their|our|my|the)?\s*(roi|revenue|sales|conversions|traffic|engagement|followers|subscribers|customers|leads|signups)?\s*(by)?\s*\d+%/i,  // "boosted their ROI by 300%", "increased conversions 200%"
        /\b\d+%\s+(savings|reduction|increase|improvement|growth|boost|more|less|higher|lower)/i,  // "60% savings", "300% increase"
        /\b(roi|return|roas) (of|by)?\s*\d+%/i,  // "ROI of 300%", "ROI 200%"
        /\b(went from|grew from|increased from)\s+\d+.*to\s+\d+/i,  // "went from 10K to 100K"
      ];

      for (const pattern of savingsPatterns) {
        if (pattern.test(item.content)) {
          return false;
        }
      }

      // Passed all checks
      return true;
    });
  }

  /**
   * Generate content suggestions for cold-start users (no posts yet)
   */
  async generateColdStartContent(
    preferences: ColdStartPreferences | null | undefined,
    count: number,
    userId?: string,
    dao?: FirestoreDAO,
    brandProfile?: PromptBrandProfile | null,
    accountId?: string
  ): Promise<GeneratedContent[]> {
    const diversityNotes = await this.getDiversityNotes(userId, accountId || undefined, dao, brandProfile);
    const promptPair = buildColdStartPrompt(preferences, count + EXTRA_SUGGESTIONS, brandProfile, diversityNotes);

    try {
      const data = await this.requestJSON('cold_start_generation', promptPair, { userId, dao });
      return this.finalizeSuggestions(data, count);
    } catch (error) {
      logger.error('Cold-start generation error:', error);
      rethrow(error, 'Failed to generate cold-start content');
    }
  }

  /**
   * Generate embedding for content using OpenAI's embedding model
   */
  private async generateEmbedding(text: string): Promise<number[]> {
    return generateEmbedding(text);
  }

  /**
   * Calculate cosine similarity between two embedding vectors
   */
  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }

    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  /**
   * Check if new content is semantically similar to recent content
   */
  private async checkSemanticSimilarity(
    newContent: string,
    recentContent: ContentWithMetadata[]
  ): Promise<SemanticSimilarityResult> {
    try {
      // Generate embedding for new content
      const newEmbedding = await this.generateEmbedding(newContent);

      // Check similarity against recent content
      for (const recent of recentContent) {
        if (!recent.embedding) continue;

        const similarity = this.cosineSimilarity(newEmbedding, recent.embedding);

        if (similarity >= SEMANTIC_SIMILARITY_THRESHOLD) {
          return {
            isSimilar: true,
            similarityScore: similarity,
            matchedContent: recent.content,
            matchedSource: recent.source,
          };
        }
      }

      return {
        isSimilar: false,
        similarityScore: 0,
      };
    } catch (error) {
      logger.error('Error checking semantic similarity:', error);
      // Don't fail generation if similarity check fails
      return { isSimilar: false, similarityScore: 0 };
    }
  }

  /**
   * Get recent content from all sources with metadata
   * Limits to last 100 posts max across all sources for performance
   * Auto-generates embeddings for posts that don't have them
   */
  private async getRecentContentWithMetadata(
    userId: string,
    accountId: string,
    dao: FirestoreDAO,
    daysBack: number = 30
  ): Promise<ContentWithMetadata[]> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);

    const allContent: ContentWithMetadata[] = [];

    try {
      // Get scheduled posts (limit 40)
      const scheduledPosts = await dao.queryScheduledPostsByAccount(userId, accountId, cutoffDate, 40);

      scheduledPosts.forEach((doc) => {
        const data = doc.data;
        allContent.push({
          content: data.content || '',
          timestamp: data.createdAt?.toDate?.() || data.createdAt || new Date(),
          embedding: data.embedding,
          topics: data.topics,
          source: 'scheduled',
          docRef: doc.ref,
          collectionName: 'scheduledPosts',
        });
      });

      // Get generated posts (limit 40)
      const generatedPosts = await dao.queryGeneratedPostsByAccount(userId, accountId, cutoffDate, 40);

      generatedPosts.forEach((doc) => {
        const data = doc.data;
        allContent.push({
          content: data.content || '',
          timestamp: data.generatedAt?.toDate?.() || data.generatedAt || new Date(),
          embedding: data.embedding,
          topics: data.topics,
          source: 'generated',
          docRef: doc.ref,
          collectionName: 'generatedPosts',
        });
      });

      // Get published Threads posts (limit 30)
      const publishedPosts = await dao.queryThreadsPostsByAccount(userId, accountId, cutoffDate, 30);

      publishedPosts.forEach((doc) => {
        const data = doc.data;
        if (data.text) {
          allContent.push({
            content: data.text,
            timestamp: data.publishedAt?.toDate?.() || data.publishedAt || new Date(),
            embedding: data.embedding,
            topics: data.topics,
            source: 'published',
            docRef: doc.ref,
            collectionName: 'threadsPosts',
          });
        }
      });

      // Sort by timestamp descending and limit to 100 total
      const sortedContent = allContent
        .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
        .slice(0, 100);

      // Auto-embed posts that don't have embeddings (fire-and-forget, don't block content generation)
      this.autoEmbedMissingPosts(sortedContent).catch(err => {
        logger.error('[AIAnalysis] Background embedding failed:', err);
      });

      return sortedContent;

    } catch (error) {
      logger.error('Error fetching recent content:', error);
      return [];
    }
  }

  /**
   * Automatically generate embeddings and topics for posts that don't have them
   * Updates Firestore documents in place
   */
  private async autoEmbedMissingPosts(content: ContentWithMetadata[]): Promise<void> {
    // Embeddings come from OpenAI only; without a key, skip instead of failing (and alerting) on every post.
    if (!process.env.OPENAI_API_KEY) return;

    const postsNeedingEmbeddings = content.filter(item => !item.embedding && item.docRef);

    if (postsNeedingEmbeddings.length === 0) {
      logger.info('✅ All posts already have embeddings');
      return;
    }

    logger.info(`🔄 Auto-embedding ${postsNeedingEmbeddings.length} posts without embeddings...`);

    // Track failures for Slack alert
    let failedCount = 0;
    let lastError: string | null = null;

    // Process in batches of 5 to avoid overwhelming the API
    const BATCH_SIZE = 5;
    for (let i = 0; i < postsNeedingEmbeddings.length; i += BATCH_SIZE) {
      const batch = postsNeedingEmbeddings.slice(i, i + BATCH_SIZE);

      await Promise.all(
        batch.map(async (item) => {
          try {
            logger.info(`  Embedding ${item.collectionName}: "${item.content.substring(0, 40)}..."`);

            // Topic extraction is disabled; only embeddings are generated.
            const embedding = await this.generateEmbedding(item.content);
            const topics: string[] = []; // Empty topics for now

            // Update in-memory object
            item.topics = topics;
            item.embedding = embedding;

            // Save to Firestore
            await item.docRef.update({
              topics,
              embedding,
              embeddingAutoGeneratedAt: new Date(),
            });

            logger.info(`  ✅ Updated ${item.collectionName} with embedding (${embedding.length} dimensions)`);
          } catch (error: any) {
            logger.error(`  ❌ Failed to embed ${item.collectionName}:`, error);
            failedCount++;
            lastError = error?.message || 'Unknown error';
            // Continue with other posts even if one fails
          }
        })
      );

      // Small delay between batches to respect rate limits
      if (i + BATCH_SIZE < postsNeedingEmbeddings.length) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    // Send Slack alert if any embeddings failed
    if (failedCount > 0) {
      alertEmbeddingFailed({
        error: lastError || 'Unknown embedding error',
        errorCode: 'EMBEDDING_BATCH_FAILED',
        contentType: 'posts',
        failedCount,
      }).catch(alertError => logger.error('Failed to send embedding alert:', alertError));
    }

    logger.info(`✅ Auto-embedding complete: ${postsNeedingEmbeddings.length - failedCount}/${postsNeedingEmbeddings.length} posts enriched`);
  }

  /**
   * Analyze topics to identify patterns and repetition
   */
  private async analyzeTopics(
    recentContent: ContentWithMetadata[]
  ): Promise<TopicAnalysis> {
    const topicMap = new Map<string, { count: number; lastUsed: Date }>();
    const repeatedTopics: string[] = [];
    const cutoffForRepeat = new Date();
    cutoffForRepeat.setDate(cutoffForRepeat.getDate() - TOPIC_REPEAT_WINDOW_DAYS);

    // Aggregate topic usage
    recentContent.forEach(item => {
      if (item.topics) {
        item.topics.forEach(topic => {
          const existing = topicMap.get(topic);
          if (existing) {
            existing.count += 1;
            if (item.timestamp > existing.lastUsed) {
              existing.lastUsed = item.timestamp;
            }
          } else {
            topicMap.set(topic, {
              count: 1,
              lastUsed: item.timestamp,
            });
          }
        });
      }
    });

    // Find repeated topics within the repeat window
    topicMap.forEach((data, topic) => {
      if (data.count >= 3 && data.lastUsed >= cutoffForRepeat) {
        repeatedTopics.push(topic);
      }
    });

    // Get all unique topics
    const allTopics = Array.from(topicMap.keys());

    // Build recent topic history
    const recentTopicHistory = Array.from(topicMap.entries())
      .map(([topic, data]) => ({
        topic,
        count: data.count,
        lastUsed: data.lastUsed,
      }))
      .sort((a, b) => b.lastUsed.getTime() - a.lastUsed.getTime())
      .slice(0, 20); // Top 20 most recent topics

    return {
      topics: allTopics,
      recentTopicHistory,
      repeatedTopics,
    };
  }

  /**
   * Enrich generated content with embeddings
   * Topic extraction is disabled; only embeddings are generated.
   * Processes content in parallel for better performance
   */
  private async enrichContentWithMetadata(
    generatedContent: GeneratedContent[]
  ): Promise<void> {
    if (!process.env.OPENAI_API_KEY) return;

    try {
      logger.info(`Enriching ${generatedContent.length} posts with embeddings...`);

      // Track failures for Slack alert
      let failedCount = 0;
      let lastError: string | null = null;

      // Process all content in parallel for speed
      await Promise.all(
        generatedContent.map(async (item) => {
          try {
            // Topic extraction is disabled; only embeddings are generated.
            const embedding = await this.generateEmbedding(item.content);

            item.topics = []; // Empty topics for now
            item.embedding = embedding;

            logger.info(`Enriched post "${item.content.substring(0, 30)}..." with embedding (${embedding.length} dimensions)`);
          } catch (itemError: any) {
            logger.error(`Failed to enrich item ${item.id}:`, itemError);
            failedCount++;
            lastError = itemError?.message || 'Unknown error';
            // Continue with other items even if one fails
          }
        })
      );

      // Send Slack alert if any embeddings failed
      if (failedCount > 0) {
        alertEmbeddingFailed({
          error: lastError || 'Unknown embedding error',
          errorCode: 'ENRICHMENT_FAILED',
          contentType: 'generated_content',
          failedCount,
        }).catch(alertError => logger.error('Failed to send embedding alert:', alertError));
      }

      logger.info(`Content enrichment complete (${generatedContent.length - failedCount}/${generatedContent.length} succeeded)`);
    } catch (error) {
      logger.error('Error enriching content with metadata:', error);
      // Don't fail the whole operation if enrichment fails
    }
  }
}
