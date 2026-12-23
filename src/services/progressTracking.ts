import { doc, getDoc, setDoc, updateDoc, serverTimestamp, FieldValue, collection, query, limit, getCountFromServer, increment } from 'firebase/firestore';
import { db } from '../firebase';

/** A synced post; only id, text and engagement metrics are read. */
export interface ProgressPost {
  id?: string;
  text?: string;
  metrics?: {
    likes?: number;
    replies?: number;
    reposts?: number;
    views?: number;
  };
}

export interface TopPost {
  id?: string;
  text: string;
  likes: number;
  replies: number;
  reposts: number;
  views: number;
  totalEngagement: number;
}

export interface ProgressMetrics {
  totalPosts: number;
  totalLikes: number;
  totalReplies: number;
  totalReposts: number;
  totalViews: number;
  avgEngagementPerPost: number;
  avgLikesPerPost: number;
  avgRepliesPerPost: number;
  avgRepostsPerPost: number;
  avgViewsPerPost: number;
  topPerformingPost: TopPost | null;
  engagementRate: number;
}

export interface ProgressImprovements {
  likesGrowth: number;
  engagementGrowth: number;
  viewsGrowth: number;
  repliesGrowth: number;
  repostsGrowth: number;
  engagementRateGrowth: number;
  absoluteLikesGain: number;
  absoluteViewsGain: number;
  absoluteEngagementGain: number;
  overallScore: number;
}

/** The userProgress/{userId} document; loosely shaped since older docs vary. */
export interface ProgressData {
  baseline?: ProgressMetrics;
  current?: ProgressMetrics;
  improvements?: ProgressImprovements;
  accountBaselines?: Record<string, { metrics: ProgressMetrics; [field: string]: unknown }>;
  milestones?: Record<string, unknown>;
  appUsageStats?: Record<string, unknown>;
  [field: string]: unknown;
}

interface AccountMetadata {
  createdAt?: string | number | Date;
  connectedAt?: string | number | Date;
}

interface AdditionalMetrics {
  accountId?: string;
  milestones?: Record<string, unknown>;
  appUsage?: Record<string, unknown>;
}

export interface ProgressInsight {
  type: string;
  message: string;
  value: number;
  growth: number;
  icon: string;
}

export interface ImprovementInsights {
  insights: ProgressInsight[];
  overallMessage: string;
  celebrationMessage: string | null;
  overallScore?: number;
  hasImprovements?: boolean;
}

class ProgressTrackingService {
  collectionName: string;

  constructor() {
    this.collectionName = 'userProgress';
  }

  // Initialize baseline metrics when user first connects their account
  async initializeBaseline(
    userId: string,
    accountId: string,
    initialPosts: ProgressPost[] = [],
    accountMetadata: AccountMetadata | null = null
  ): Promise<ProgressData | null> {
    try {
      const progressRef = doc(db, this.collectionName, userId);
      const existingProgress = await getDoc(progressRef);

      const existingData: ProgressData | null = existingProgress.exists() ? existingProgress.data() : null;
      const accountBaselines: NonNullable<ProgressData['accountBaselines']> = existingData?.accountBaselines || {};

      // Check if THIS specific account already has a baseline
      if (accountBaselines[accountId]) {
        console.log('Baseline already set for account:', accountId, '- preserving it');

        // Still update with current posts if provided
        if (initialPosts && initialPosts.length > 0) {
          console.log('Updating progress with current posts...');
          return await this.updateProgress(userId, initialPosts, { accountId });
        }
        return existingData;
      }

      // Calculate baseline metrics from initial posts FOR THIS ACCOUNT
      const baseline = this.calculateMetrics(initialPosts);

      // Determine baseline date - use account creation date if available, otherwise current time
      let baselineDate: FieldValue | Date = serverTimestamp();
      if (accountMetadata?.createdAt) {
        // Use the account's actual creation date from Threads
        baselineDate = new Date(accountMetadata.createdAt);
        console.log('Using account creation date for baseline:', baselineDate);
      } else if (accountMetadata?.connectedAt) {
        // Fallback to when they connected it to Sidecar
        baselineDate = new Date(accountMetadata.connectedAt);
        console.log('Using account connection date for baseline:', baselineDate);
      }

      // Add this account's baseline to the map
      accountBaselines[accountId] = {
        accountId,
        baselineDate: baselineDate, // When THIS account was created/connected
        metrics: {
          totalPosts: baseline.totalPosts,
          totalLikes: baseline.totalLikes,
          totalReplies: baseline.totalReplies,
          totalReposts: baseline.totalReposts,
          totalViews: baseline.totalViews,
          avgEngagementPerPost: baseline.avgEngagementPerPost,
          avgLikesPerPost: baseline.avgLikesPerPost,
          avgRepliesPerPost: baseline.avgRepliesPerPost,
          avgRepostsPerPost: baseline.avgRepostsPerPost,
          avgViewsPerPost: baseline.avgViewsPerPost,
          topPerformingPost: baseline.topPerformingPost,
          engagementRate: baseline.engagementRate,
        },
      };

      const progressData: ProgressData = {
        userId,
        accountId, // Primary/first account ID
        lastAccountId: accountId, // Track most recent account
        connectedAccounts: [...new Set([...((existingData?.connectedAccounts as string[] | undefined) || []), accountId])],
        baselineSet: true,
        // Keep the original Sidecar join date if it exists, otherwise set it now
        sidecarJoinDate: existingData?.sidecarJoinDate || serverTimestamp(),
        accountBaselines, // Per-account baselines with their connection dates
        // Keep the old 'baseline' for backwards compatibility with first account
        baseline: existingData?.baseline || {
          totalPosts: baseline.totalPosts,
          totalLikes: baseline.totalLikes,
          totalReplies: baseline.totalReplies,
          totalReposts: baseline.totalReposts,
          totalViews: baseline.totalViews,
          avgEngagementPerPost: baseline.avgEngagementPerPost,
          avgLikesPerPost: baseline.avgLikesPerPost,
          avgRepliesPerPost: baseline.avgRepliesPerPost,
          avgRepostsPerPost: baseline.avgRepostsPerPost,
          avgViewsPerPost: baseline.avgViewsPerPost,
          topPerformingPost: baseline.topPerformingPost,
          engagementRate: baseline.engagementRate,
        },
        milestones: existingData?.milestones || {
          firstAnalysis: false,
          firstGeneratedContent: false,
          firstScheduledPost: false,
          first100Likes: baseline.totalLikes >= 100,
          first1000Views: baseline.totalViews >= 1000,
          consistentPosting: false,
        },
        // Placeholder until updateProgress stores the full calculateImprovements() result
        improvements: existingData?.improvements || ({
          likesGrowth: 0,
          engagementGrowth: 0,
          viewsGrowth: 0,
          postFrequencyImprovement: 0,
        } as unknown as ProgressImprovements),
        appUsageStats: existingData?.appUsageStats || {
          totalAnalyses: 0,
          totalGeneratedContent: 0,
          totalScheduledPosts: 0,
          totalPostedBySidecar: 0,
          daysUsingApp: 0,
          lastActiveDate: serverTimestamp(),
        },
        updatedAt: serverTimestamp(),
      };

      if (existingData) {
        // Update existing document
        await updateDoc(progressRef, progressData);
        console.log('✅ Baseline initialized for new account:', accountId);
      } else {
        // Create new document
        await setDoc(progressRef, progressData);
        console.log('✅ First account baseline initialized for user:', userId);
      }
      return progressData;
    } catch (error) {
      console.error('Error initializing baseline:', error);
      throw error;
    }
  }

  // Update current metrics and calculate improvements
  async updateProgress(userId: string, currentPosts: ProgressPost[] = [], additionalMetrics: AdditionalMetrics = {}): Promise<ProgressData | null> {
    try {
      const progressRef = doc(db, this.collectionName, userId);
      const existingProgress = await getDoc(progressRef);

      if (!existingProgress.exists()) {
        console.warn('No baseline found, initializing now...');
        return await this.initializeBaseline(userId, additionalMetrics.accountId as string, currentPosts);
      }

      const progressData: ProgressData = existingProgress.data();
      const currentMetrics = this.calculateMetrics(currentPosts);
      const improvements = this.calculateImprovements(progressData.baseline as ProgressMetrics, currentMetrics);

      // Update milestones
      const updatedMilestones = {
        ...progressData.milestones,
        first100Likes: currentMetrics.totalLikes >= 100,
        first1000Views: currentMetrics.totalViews >= 1000,
        // Add more milestone checks as needed
        ...additionalMetrics.milestones || {},
      };

      // Update app usage stats
      const updatedAppUsage = {
        ...progressData.appUsageStats,
        ...additionalMetrics.appUsage || {},
        lastActiveDate: serverTimestamp(),
      };

      const updateData = {
        current: currentMetrics,
        improvements,
        milestones: updatedMilestones,
        appUsageStats: updatedAppUsage,
        updatedAt: serverTimestamp(),
      };

      await updateDoc(progressRef, updateData);

      // Return the combined data
      return {
        ...progressData,
        ...updateData,
      };
    } catch (error) {
      console.error('Error updating progress:', error);
      throw error;
    }
  }

  // Get user's progress data
  async getProgress(userId: string): Promise<ProgressData | null> {
    try {
      const progressRef = doc(db, this.collectionName, userId);
      const progressSnap = await getDoc(progressRef);

      if (!progressSnap.exists()) {
        return null;
      }

      return progressSnap.data();
    } catch (error) {
      console.error('Error getting progress:', error);
      throw error;
    }
  }

  // True if the user has ever scheduled a post. Published posts stay in this collection,
  // so it is the source of truth for "first post" (the progress counters were never backfilled).
  async hasScheduledAnyPost(userId: string): Promise<boolean> {
    const posts = query(collection(db, 'users', userId, 'scheduledPosts'), limit(1));
    const snapshot = await getCountFromServer(posts);
    return snapshot.data().count > 0;
  }

  // Track specific app usage milestones (creates the progress record if missing)
  async trackMilestone(userId: string, milestone: string, additionalData: Record<string, unknown> = {}): Promise<void> {
    try {
      const progressRef = doc(db, this.collectionName, userId);
      await setDoc(progressRef, {
        milestones: {
          [milestone]: true,
          [`${milestone}Date`]: serverTimestamp(),
        },
        ...additionalData,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      console.log(`✅ Milestone tracked: ${milestone} for user:`, userId);
    } catch (error) {
      console.error('Error tracking milestone:', error);
      throw error;
    }
  }

  // Track app usage counters (creates the progress record if missing; increments atomically)
  async trackAppUsage(userId: string, usageType: string, amount: number = 1): Promise<void> {
    try {
      const progressRef = doc(db, this.collectionName, userId);
      await setDoc(progressRef, {
        appUsageStats: {
          [usageType]: increment(amount),
          lastActiveDate: serverTimestamp(),
        },
        updatedAt: serverTimestamp(),
      }, { merge: true });
    } catch (error) {
      console.error('Error tracking app usage:', error);
      throw error;
    }
  }

  // Calculate metrics from posts array
  calculateMetrics(posts: ProgressPost[] | null | undefined): ProgressMetrics {
    if (!posts || posts.length === 0) {
      return {
        totalPosts: 0,
        totalLikes: 0,
        totalReplies: 0,
        totalReposts: 0,
        totalViews: 0,
        avgEngagementPerPost: 0,
        avgLikesPerPost: 0,
        avgRepliesPerPost: 0,
        avgRepostsPerPost: 0,
        avgViewsPerPost: 0,
        topPerformingPost: null,
        engagementRate: 0,
      };
    }

    const totalLikes = posts.reduce((sum, post) => sum + (post.metrics?.likes || 0), 0);
    const totalReplies = posts.reduce((sum, post) => sum + (post.metrics?.replies || 0), 0);
    const totalReposts = posts.reduce((sum, post) => sum + (post.metrics?.reposts || 0), 0);
    const totalViews = posts.reduce((sum, post) => sum + (post.metrics?.views || 0), 0);

    const totalEngagement = totalLikes + totalReplies + totalReposts;
    const avgEngagementPerPost = posts.length > 0 ? Math.round(totalEngagement / posts.length) : 0;

    // Find top performing post
    const topPerformingPost = posts.reduce<ProgressPost | null>((top, current) => {
      const currentEngagement = (current.metrics?.likes || 0) +
                              (current.metrics?.replies || 0) +
                              (current.metrics?.reposts || 0);
      const topEngagement = top ? ((top.metrics?.likes || 0) +
                                 (top.metrics?.replies || 0) +
                                 (top.metrics?.reposts || 0)) : 0;
      return currentEngagement > topEngagement ? current : top;
    }, null);

    // Calculate engagement rate (engagement / views * 100)
    const engagementRate = totalViews > 0 ? Math.round((totalEngagement / totalViews) * 100 * 100) / 100 : 0;

    return {
      totalPosts: posts.length,
      totalLikes,
      totalReplies,
      totalReposts,
      totalViews,
      avgEngagementPerPost,
      avgLikesPerPost: posts.length > 0 ? Math.round(totalLikes / posts.length) : 0,
      avgRepliesPerPost: posts.length > 0 ? Math.round(totalReplies / posts.length) : 0,
      avgRepostsPerPost: posts.length > 0 ? Math.round(totalReposts / posts.length) : 0,
      avgViewsPerPost: posts.length > 0 ? Math.round(totalViews / posts.length) : 0,
      topPerformingPost: topPerformingPost ? {
        id: topPerformingPost.id,
        text: (topPerformingPost.text || '').substring(0, 100),
        likes: topPerformingPost.metrics?.likes || 0,
        replies: topPerformingPost.metrics?.replies || 0,
        reposts: topPerformingPost.metrics?.reposts || 0,
        views: topPerformingPost.metrics?.views || 0,
        totalEngagement: (topPerformingPost.metrics?.likes || 0) +
                        (topPerformingPost.metrics?.replies || 0) +
                        (topPerformingPost.metrics?.reposts || 0),
      } : null,
      engagementRate,
    };
  }

  // Calculate improvements from baseline to current
  calculateImprovements(baseline: ProgressMetrics, current: ProgressMetrics): ProgressImprovements {
    const improvements = {} as ProgressImprovements;

    // Calculate percentage improvements
    improvements.likesGrowth = this.calculatePercentageGrowth(baseline.totalLikes, current.totalLikes);
    improvements.engagementGrowth = this.calculatePercentageGrowth(baseline.avgEngagementPerPost, current.avgEngagementPerPost);
    improvements.viewsGrowth = this.calculatePercentageGrowth(baseline.totalViews, current.totalViews);
    improvements.repliesGrowth = this.calculatePercentageGrowth(baseline.totalReplies, current.totalReplies);
    improvements.repostsGrowth = this.calculatePercentageGrowth(baseline.totalReposts, current.totalReposts);
    improvements.engagementRateGrowth = this.calculatePercentageGrowth(baseline.engagementRate, current.engagementRate);

    // Calculate absolute improvements
    improvements.absoluteLikesGain = current.totalLikes - baseline.totalLikes;
    improvements.absoluteViewsGain = current.totalViews - baseline.totalViews;
    improvements.absoluteEngagementGain = current.avgEngagementPerPost - baseline.avgEngagementPerPost;

    // Determine overall improvement score (weighted average)
    improvements.overallScore = Math.round(
      (improvements.likesGrowth * 0.3 +
       improvements.engagementGrowth * 0.3 +
       improvements.viewsGrowth * 0.2 +
       improvements.repliesGrowth * 0.1 +
       improvements.repostsGrowth * 0.1) * 100
    ) / 100;

    return improvements;
  }

  // Helper to calculate percentage growth
  calculatePercentageGrowth(baseline: number, current: number): number {
    if (baseline === 0) {
      return current > 0 ? 100 : 0; // If starting from 0, any increase is 100%+
    }
    return Math.round(((current - baseline) / baseline) * 100 * 100) / 100;
  }

  // Get improvement insights with human-friendly messages
  getImprovementInsights(progressData: ProgressData | null, accountId: string | null = null): ImprovementInsights {
    if (!progressData) {
      return {
        insights: [],
        overallMessage: "Keep posting to see your progress!",
        celebrationMessage: null,
      };
    }

    // Use account-specific baseline if provided
    let baseline = progressData.baseline;
    let current = progressData.current;

    if (accountId && progressData.accountBaselines?.[accountId]) {
      baseline = progressData.accountBaselines[accountId].metrics;
      // Recalculate improvements for this specific account
      const accountImprovements = this.calculateImprovements(baseline, (current || baseline) as ProgressMetrics);
      progressData = { ...progressData, improvements: accountImprovements };
    }

    if (!progressData.improvements) {
      return {
        insights: [],
        overallMessage: "Keep posting to see your progress!",
        celebrationMessage: null,
      };
    }

    const improvements = progressData.improvements;
    const insights: ProgressInsight[] = [];
    let celebrationMessage: string | null = null;

    // Generate specific insights
    if (improvements.likesGrowth > 0) {
      insights.push({
        type: 'likes',
        message: `Your posts are getting ${improvements.likesGrowth}% more likes!`,
        value: improvements.absoluteLikesGain,
        growth: improvements.likesGrowth,
        icon: '❤️',
      });
    }

    if (improvements.engagementGrowth > 0) {
      insights.push({
        type: 'engagement',
        message: `Your average engagement per post improved by ${improvements.engagementGrowth}%`,
        value: improvements.absoluteEngagementGain,
        growth: improvements.engagementGrowth,
        icon: '🚀',
      });
    }

    if (improvements.viewsGrowth > 0) {
      insights.push({
        type: 'views',
        message: `Your content is reaching ${improvements.viewsGrowth}% more people!`,
        value: improvements.absoluteViewsGain,
        growth: improvements.viewsGrowth,
        icon: '👀',
      });
    }

    if (improvements.engagementRateGrowth > 0) {
      insights.push({
        type: 'engagement_rate',
        message: `Your engagement rate improved by ${improvements.engagementRateGrowth}%`,
        value: improvements.engagementRateGrowth,
        growth: improvements.engagementRateGrowth,
        icon: '📈',
      });
    }

    // Generate celebration message for significant improvements
    if (improvements.overallScore > 25) {
      celebrationMessage = "🎉 Amazing progress! Your content strategy is working!";
    } else if (improvements.overallScore > 10) {
      celebrationMessage = "✨ Great improvement! Keep up the good work!";
    }

    // Overall message
    let overallMessage = "Keep posting to see your progress!";
    if (insights.length > 0) {
      overallMessage = `You've made ${insights.length} key improvement${insights.length === 1 ? '' : 's'} since using Sidecar!`;
    }

    return {
      insights,
      overallMessage,
      celebrationMessage,
      overallScore: improvements.overallScore,
      hasImprovements: insights.length > 0,
    };
  }
}

// Create singleton instance
const progressTrackingService = new ProgressTrackingService();
export default progressTrackingService;