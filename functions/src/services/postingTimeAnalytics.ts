import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

export interface PostData {
  publishedAt: Date;
  metrics: {
    likes?: number;
    replies?: number;
    reposts?: number;
    quotes?: number;
  };
}

interface TimeSlotData {
  postCount: number;
  totalLikes: number;
  totalReplies: number;
  totalReposts: number;
  totalQuotes: number;
  avgReactions: number;
  engagementRate: number;
  consistency: number;
}

interface BestTimesAnalysis {
  hourly: { [hour: string]: TimeSlotData };
  daily: { [dayOfWeek: string]: TimeSlotData & { hourlyBreakdown: { [hour: string]: TimeSlotData } } };
  totalPosts: number;
  confidence: 'low' | 'medium' | 'high';
  lastAnalyzed: string;
}

export class PostingTimeAnalyticsService {
  constructor(private dao: FirestoreDAO) {}

  async analyzeBestPostingTimes(accountId: string, options: {
    minPostsRequired?: number;
    daysBack?: number;
  } = {}): Promise<BestTimesAnalysis> {
    const { minPostsRequired = 5, daysBack = 90 } = options;
    
    // Get historical posts for the account
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);
    
    try {
      const posts = await this.dao.getThreadsPosts(
        accountId, 
        1000, // Get up to 1000 posts for analysis
        cutoffDate.toISOString()
      );

      if (posts.length < minPostsRequired) {
        throw new Error(`Insufficient data: ${posts.length} posts found, minimum ${minPostsRequired} required`);
      }

      return this.analyzePostingPatterns(posts);
    } catch (error) {
      logger.error('Error analyzing posting times:', error);
      throw new Error(`Failed to analyze posting times: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private analyzePostingPatterns(posts: any[]): BestTimesAnalysis {
    const hourlyStats: { [hour: string]: TimeSlotData } = {};
    const dailyStats: { [dayOfWeek: string]: TimeSlotData & { hourlyBreakdown: { [hour: string]: TimeSlotData } } } = {};

    // Initialize stats structures
    for (let hour = 0; hour < 24; hour++) {
      hourlyStats[hour] = this.initializeTimeSlotData();
    }

    for (let day = 0; day < 7; day++) {
      dailyStats[day] = {
        ...this.initializeTimeSlotData(),
        hourlyBreakdown: {}
      };
      
      // Initialize hourly breakdown for each day
      for (let hour = 0; hour < 24; hour++) {
        dailyStats[day].hourlyBreakdown[hour] = this.initializeTimeSlotData();
      }
    }

    // Analyze each post
    posts.forEach(post => {
      const publishedAt = new Date(post.publishedAt);
      const hour = publishedAt.getHours();
      const dayOfWeek = publishedAt.getDay();
      const metrics = post.metrics || {};

      const reactions = {
        likes: metrics.likes || 0,
        replies: metrics.replies || 0,
        reposts: metrics.reposts || 0,
        quotes: metrics.quotes || 0
      };

      const totalReactions = Object.values(reactions).reduce((sum, count) => sum + count, 0);

      // Update hourly stats
      this.updateTimeSlotData(hourlyStats[hour], reactions, totalReactions);

      // Update daily stats
      this.updateTimeSlotData(dailyStats[dayOfWeek], reactions, totalReactions);
      
      // Update hourly breakdown for the day
      this.updateTimeSlotData(dailyStats[dayOfWeek].hourlyBreakdown[hour], reactions, totalReactions);
    });

    // Calculate final metrics
    this.calculateFinalMetrics(hourlyStats);
    this.calculateFinalMetrics(dailyStats);
    
    // Calculate consistency scores for daily stats
    Object.values(dailyStats).forEach(dayData => {
      this.calculateFinalMetrics(dayData.hourlyBreakdown);
      dayData.consistency = this.calculateConsistency(dayData.hourlyBreakdown);
    });

    const confidence = this.calculateOverallConfidence(posts.length, hourlyStats);

    return {
      hourly: hourlyStats,
      daily: dailyStats,
      totalPosts: posts.length,
      confidence,
      lastAnalyzed: new Date().toISOString()
    };
  }

  private initializeTimeSlotData(): TimeSlotData {
    return {
      postCount: 0,
      totalLikes: 0,
      totalReplies: 0,
      totalReposts: 0,
      totalQuotes: 0,
      avgReactions: 0,
      engagementRate: 0,
      consistency: 0
    };
  }

  private updateTimeSlotData(
    slotData: TimeSlotData, 
    reactions: { likes: number; replies: number; reposts: number; quotes: number },
    totalReactions: number
  ): void {
    slotData.postCount++;
    slotData.totalLikes += reactions.likes;
    slotData.totalReplies += reactions.replies;
    slotData.totalReposts += reactions.reposts;
    slotData.totalQuotes += reactions.quotes;
  }

  private calculateFinalMetrics(stats: { [key: string]: TimeSlotData }): void {
    Object.values(stats).forEach(slotData => {
      if (slotData.postCount > 0) {
        const totalReactions = slotData.totalLikes + slotData.totalReplies + 
                              slotData.totalReposts + slotData.totalQuotes;
        
        slotData.avgReactions = totalReactions / slotData.postCount;
        
        // Calculate engagement rate (reactions per post)
        slotData.engagementRate = slotData.avgReactions;
      }
    });
  }

  private calculateConsistency(hourlyBreakdown: { [hour: string]: TimeSlotData }): number {
    const hourlyRates = Object.values(hourlyBreakdown)
      .filter(data => data.postCount > 0)
      .map(data => data.engagementRate);
    
    if (hourlyRates.length < 2) return 0;

    const mean = hourlyRates.reduce((sum, rate) => sum + rate, 0) / hourlyRates.length;
    const variance = hourlyRates.reduce((sum, rate) => sum + Math.pow(rate - mean, 2), 0) / hourlyRates.length;
    const standardDeviation = Math.sqrt(variance);
    
    // Consistency score: lower standard deviation = higher consistency
    const consistencyScore = mean > 0 ? Math.max(0, 1 - (standardDeviation / mean)) : 0;
    return Math.min(1, consistencyScore);
  }

  private calculateOverallConfidence(totalPosts: number, hourlyStats: { [hour: string]: TimeSlotData }): 'low' | 'medium' | 'high' {
    // Check data distribution across hours
    const activeHours = Object.values(hourlyStats).filter(data => data.postCount > 0).length;
    const avgPostsPerActiveHour = totalPosts / Math.max(1, activeHours);

    if (totalPosts >= 50 && activeHours >= 8 && avgPostsPerActiveHour >= 3) {
      return 'high';
    } else if (totalPosts >= 20 && activeHours >= 4 && avgPostsPerActiveHour >= 2) {
      return 'medium';
    } else {
      return 'low';
    }
  }

  // Get posting time recommendations
  async getPostingRecommendations(accountId: string, count: number = 5): Promise<{
    recommendations: Array<{
      hour: number;
      dayOfWeek: number;
      score: number;
      confidence: string;
      reason: string;
    }>;
    basedOnPosts: number;
    confidence: string;
  }> {
    try {
      const analysis = await this.analyzeBestPostingTimes(accountId);
      
      // Create recommendations by combining hourly and daily insights
      const recommendations: Array<{
        hour: number;
        dayOfWeek: number;
        score: number;
        confidence: string;
        reason: string;
      }> = [];
      
      // Get top performing hours
      const sortedHours = Object.entries(analysis.hourly)
        .filter(([, data]) => data.postCount > 0)
        .sort(([, a], [, b]) => b.engagementRate - a.engagementRate)
        .slice(0, count * 2); // Get more than needed to have options

      sortedHours.forEach(([hour, hourData]) => {
        // Find best day for this hour
        const bestDay = this.findBestDayForHour(analysis.daily, parseInt(hour));
        const dayData = analysis.daily[bestDay];
        const combinedScore = (hourData.engagementRate + dayData.engagementRate) / 2;
        
        recommendations.push({
          hour: parseInt(hour),
          dayOfWeek: bestDay,
          score: combinedScore,
          confidence: hourData.postCount >= 3 ? 'high' : hourData.postCount >= 2 ? 'medium' : 'low',
          reason: this.generateRecommendationReason(hour, hourData, bestDay, dayData)
        });
      });

      // Sort by score and take top recommendations
      const topRecommendations = recommendations
        .sort((a, b) => b.score - a.score)
        .slice(0, count);

      return {
        recommendations: topRecommendations,
        basedOnPosts: analysis.totalPosts,
        confidence: analysis.confidence
      };
    } catch (error) {
      logger.warn('Could not generate personalized recommendations:', error instanceof Error ? error.message : 'Unknown error');
      return this.getDefaultRecommendations();
    }
  }

  private findBestDayForHour(dailyData: { [dayOfWeek: string]: TimeSlotData & { hourlyBreakdown: { [hour: string]: TimeSlotData } } }, hour: number): number {
    let bestDay = 1; // Default to Monday
    let bestScore = 0;

    Object.entries(dailyData).forEach(([dayStr, dayData]) => {
      const day = parseInt(dayStr);
      const hourData = dayData.hourlyBreakdown[hour];
      
      if (hourData && hourData.postCount > 0 && hourData.engagementRate > bestScore) {
        bestScore = hourData.engagementRate;
        bestDay = day;
      }
    });

    return bestDay;
  }

  private generateRecommendationReason(hour: string, hourData: TimeSlotData, dayOfWeek: number, dayData: TimeSlotData): string {
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const timeFormatted = this.formatHour(parseInt(hour));
    const dayName = dayNames[dayOfWeek] || 'weekday';
    
    const avgReactions = Math.round(hourData.avgReactions * 10) / 10;
    const postCount = hourData.postCount;
    
    return `${avgReactions} avg reactions on ${dayName}s at ${timeFormatted} (${postCount} posts)`;
  }

  private formatHour(hour: number): string {
    if (hour === 0) return '12:00 AM';
    if (hour === 12) return '12:00 PM';
    if (hour < 12) return `${hour}:00 AM`;
    return `${hour - 12}:00 PM`;
  }

  private getDefaultRecommendations() {
    return {
      recommendations: [
        { hour: 9, dayOfWeek: 1, score: 0, confidence: 'low', reason: 'Monday morning (industry standard)' },
        { hour: 12, dayOfWeek: 2, score: 0, confidence: 'low', reason: 'Tuesday lunch (industry standard)' },
        { hour: 15, dayOfWeek: 3, score: 0, confidence: 'low', reason: 'Wednesday afternoon (industry standard)' },
        { hour: 18, dayOfWeek: 4, score: 0, confidence: 'low', reason: 'Thursday evening (industry standard)' },
        { hour: 10, dayOfWeek: 5, score: 0, confidence: 'low', reason: 'Friday morning (industry standard)' }
      ],
      basedOnPosts: 0,
      confidence: 'low' as const
    };
  }

  // ============================================
  // TOP PERFORMER IDENTIFICATION FOR RECYCLING
  // ============================================

  /**
   * Calculate engagement score for a post
   * Uses weighted formula: likes + replies*2 + reposts*3 + quotes
   */
  calculateEngagementScore(metrics: {
    likes?: number;
    replies?: number;
    reposts?: number;
    quotes?: number;
  }): number {
    const likes = metrics.likes || 0;
    const replies = metrics.replies || 0;
    const reposts = metrics.reposts || 0;
    const quotes = metrics.quotes || 0;

    // Weighted score: replies and reposts are more valuable indicators
    return likes + (replies * 2) + (reposts * 3) + quotes;
  }

  /**
   * Identify top-performing posts that could be recycled
   * Returns posts that qualify based on engagement threshold
   */
  async identifyTopPerformers(userId: string, accountId: string, options: {
    thresholdType: 'percentile' | 'absolute';
    thresholdValue: number;  // percentile (e.g., 10 for top 10%) or absolute score
    daysBack?: number;
    minAge?: number;         // Minimum days old (to ensure mature metrics)
    excludePostIds?: string[]; // Posts already in evergreen library
    blacklistedTopics?: string[];
    limit?: number;
    channelType?: string;    // Channel type for fetching posts
  } = {
    thresholdType: 'percentile',
    thresholdValue: 10,
  }): Promise<{
    topPerformers: Array<{
      postId: string;
      channelPostId: string;
      content: string;
      media?: Array<{ url: string; type?: string }>;
      publishedAt: Date;
      metrics: {
        likes: number;
        replies: number;
        reposts: number;
        quotes?: number;
        views?: number;
      };
      engagementScore: number;
      percentile: number;
    }>;
    averageScore: number;
    thresholdScore: number;
    totalPostsAnalyzed: number;
  }> {
    const {
      thresholdType,
      thresholdValue,
      daysBack = 90,
      minAge = 7,
      excludePostIds = [],
      blacklistedTopics = [],
      limit = 20,
      channelType = 'threads',
    } = options;

    // Calculate date ranges
    const now = new Date();
    const cutoffDate = new Date(now);
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);

    const maxDate = new Date(now);
    maxDate.setDate(maxDate.getDate() - minAge); // Must be at least minAge days old

    try {
      // Get posts from the account (channel-agnostic)
      const posts = await this.dao.getPostsForChannel(
        accountId,
        channelType,
        500 // Get enough posts for meaningful analysis
      );

      if (posts.length === 0) {
        return {
          topPerformers: [],
          averageScore: 0,
          thresholdScore: 0,
          totalPostsAnalyzed: 0,
        };
      }

      // Calculate engagement scores and filter
      const scoredPosts = posts
        .filter(post => {
          // Get platform-agnostic content field
          const content = post.text || post.content || '';

          // Must have text content
          if (!content || content.trim().length < 10) return false;

          // Must be old enough for mature metrics
          const postDate = new Date(post.publishedAt || post.timestamp || post.createdAt);
          if (postDate > maxDate) return false;

          // Get platform-agnostic post ID
          const postId = post.threadsPostId || post.blueskyUri || post.mastodonId || post.instagramId || post.id;

          // Exclude already-evergreen posts
          if (postId && excludePostIds.includes(postId)) return false;

          // Exclude blacklisted topics (simple keyword match)
          if (blacklistedTopics.length > 0) {
            const lowerText = content.toLowerCase();
            if (blacklistedTopics.some(topic => lowerText.includes(topic.toLowerCase()))) {
              return false;
            }
          }

          return true;
        })
        .map(post => {
          // Platform-agnostic field mapping
          const content = post.text || post.content || '';
          const postId = post.threadsPostId || post.blueskyUri || post.mastodonId || post.instagramId || post.id || '';
          const publishedAt = post.publishedAt || post.timestamp || post.createdAt;

          return {
            postId,
            channelPostId: postId,
            content,
            media: (post.media || []).filter((m): m is { url: string; type?: string } => !!m.url).map(m => ({ url: m.url, type: m.type })),
            publishedAt: new Date(publishedAt),
            channelType,
            accountId,
            metrics: {
              likes: post.metrics?.likes || post.likeCount || 0,
              replies: post.metrics?.replies || post.replyCount || 0,
              reposts: post.metrics?.reposts || post.repostCount || post.reblogCount || 0,
              quotes: post.metrics?.quotes || 0,
              views: post.metrics?.views || 0,
            },
            engagementScore: this.calculateEngagementScore(post.metrics || {
              likes: post.likeCount || 0,
              replies: post.replyCount || 0,
              reposts: post.repostCount || post.reblogCount || 0,
            }),
            percentile: 0, // Will be calculated below
          };
        })
        .sort((a, b) => b.engagementScore - a.engagementScore);

      if (scoredPosts.length === 0) {
        return {
          topPerformers: [],
          averageScore: 0,
          thresholdScore: 0,
          totalPostsAnalyzed: posts.length,
        };
      }

      // Calculate percentiles
      scoredPosts.forEach((post, index) => {
        post.percentile = Math.round((1 - index / scoredPosts.length) * 100);
      });

      // Calculate average and threshold
      const totalScore = scoredPosts.reduce((sum, p) => sum + p.engagementScore, 0);
      const averageScore = totalScore / scoredPosts.length;

      let thresholdScore: number;
      if (thresholdType === 'percentile') {
        // Top X% - find the score at that percentile
        const cutoffIndex = Math.floor(scoredPosts.length * (thresholdValue / 100));
        thresholdScore = scoredPosts[Math.min(cutoffIndex, scoredPosts.length - 1)]?.engagementScore || 0;
      } else {
        // Absolute score threshold
        thresholdScore = thresholdValue;
      }

      // Filter to top performers
      const topPerformers = scoredPosts
        .filter(post => {
          if (thresholdType === 'percentile') {
            return post.percentile >= (100 - thresholdValue);
          } else {
            return post.engagementScore >= thresholdValue;
          }
        })
        .slice(0, limit);

      return {
        topPerformers,
        averageScore: Math.round(averageScore * 10) / 10,
        thresholdScore: Math.round(thresholdScore * 10) / 10,
        totalPostsAnalyzed: scoredPosts.length,
      };
    } catch (error) {
      logger.error('[TopPerformers] Error identifying top performers:', error);
      throw new Error(`Failed to identify top performers: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get suggested posts for evergreen library based on user's settings
   */
  async getSuggestedEvergreenPosts(userId: string, accountId: string, settings?: {
    engagementThreshold?: { type: 'percentile' | 'absolute'; value: number };
    blacklistedTopics?: string[];
  }, channelType?: string): Promise<Array<{
    postId: string;
    channelPostId: string;
    content: string;
    media?: Array<{ url: string; type?: string }>;
    publishedAt: Date;
    metrics: {
      likes: number;
      replies: number;
      reposts: number;
      quotes?: number;
      views?: number;
    };
    engagementScore: number;
    percentile: number;
    reason: string;
  }>> {
    const recyclingSettings = settings || await this.dao.getRecyclingSettings(userId);

    // Get existing evergreen post IDs to exclude
    const { posts: existingEvergreen } = await this.dao.getEvergreenPosts(userId, { accountId });
    const excludePostIds = existingEvergreen.map((p: any) => p.sourcePostId).filter(Boolean);

    const result = await this.identifyTopPerformers(userId, accountId, {
      thresholdType: recyclingSettings.engagementThreshold?.type || 'percentile',
      thresholdValue: recyclingSettings.engagementThreshold?.value || 10,
      blacklistedTopics: recyclingSettings.blacklistedTopics || [],
      excludePostIds,
      limit: 10,
      channelType,
    });

    // Add reason for each suggestion
    return result.topPerformers.map(post => ({
      ...post,
      reason: `Top ${post.percentile}% performer with ${post.engagementScore} engagement score`,
    }));
  }
}