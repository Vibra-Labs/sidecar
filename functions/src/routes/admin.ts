import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { adminRateLimit } from '../middleware/rateLimiter';
import { migrateToMultiAccounts, rollbackMultiAccountMigration } from '../scripts/migrateToMultiAccounts';
import * as admin from 'firebase-admin';
import Busboy from 'busboy';
import { sendSlackAlert } from '../services/slackAlerts';
import logger from '../utils/logger';
import { createImpersonationRoutes } from './admin/impersonation';
import { createConfigRoutes } from './admin/config';
import { createUserFunnelRoutes } from './admin/userFunnel';

/**
 * Create admin middleware that checks user's admin status via DAO
 * Admin status is determined by the isAdmin field in the user's Firestore document
 * To grant admin access: Set isAdmin: true in Firestore for the user
 */
function createRequireAdmin(dao: FirestoreDAO) {
  return async function requireAdmin(req: any, res: any, next: any) {
    const authReq = req as AuthenticatedRequest;
    const user = authReq.user;

    if (!user) {
      res.status(403).json({ code: 'ADMIN_REQUIRED', message: 'Admin access required' });
      return;
    }

    try {
      // Use DAO method to check admin status (checks isAdmin field in Firestore)
      const isAdmin = await dao.isAdminUser(user.uid);
      if (isAdmin) {
        next();
        return;
      }
    } catch (error) {
      logger.error('Error checking admin status', error as Error);
      // Don't expose internal errors - just deny access
    }

    res.status(403).json({ code: 'ADMIN_REQUIRED', message: 'Admin access required' });
  };
}

// Helper to parse multipart form data using busboy (works with Firebase Functions v2)
function parseMultipartForm(req: any): Promise<{ buffer: Buffer; filename: string; mimetype: string }> {
  return new Promise((resolve, reject) => {
    const busboy = Busboy({ headers: req.headers });
    const chunks: Buffer[] = [];
    let filename = '';
    let mimetype = '';

    busboy.on('file', (fieldname: string, file: NodeJS.ReadableStream, info: { filename: string; encoding: string; mimeType: string }) => {
      filename = info.filename;
      mimetype = info.mimeType;

      file.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
    });

    busboy.on('finish', () => {
      if (chunks.length === 0) {
        reject(new Error('No file uploaded'));
        return;
      }
      resolve({
        buffer: Buffer.concat(chunks),
        filename,
        mimetype
      });
    });

    busboy.on('error', (err: Error) => {
      reject(err);
    });

    // Use rawBody if available (Firebase Functions v2), otherwise pipe request
    if (req.rawBody) {
      busboy.end(req.rawBody);
    } else {
      req.pipe(busboy);
    }
  });
}

export function createAdminRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // Create admin middleware with injected DAO
  const requireAdmin = createRequireAdmin(dao);

  // Mount modular admin routes
  router.use('/impersonate', createImpersonationRoutes(dao, requireAdmin));
  router.use('/', createConfigRoutes(dao, requireAdmin));
  router.use('/user-funnel', createUserFunnelRoutes(dao, requireAdmin));

  // GET /admin/token-analytics - Get application-wide token usage analytics
  router.get('/token-analytics', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { timeframe = '7d', userId } = req.query;
      
      let startDate = new Date();
      switch (timeframe) {
        case '1d': startDate.setDate(startDate.getDate() - 1); break;
        case '7d': startDate.setDate(startDate.getDate() - 7); break;
        case '30d': startDate.setDate(startDate.getDate() - 30); break;
        case '90d': startDate.setDate(startDate.getDate() - 90); break;
        default: startDate.setDate(startDate.getDate() - 7);
      }

      // Query token usage via DAO
      const usage = await dao.queryTokenUsageForAdmin({
        startDate,
        userId: userId as string | undefined,
        limit: 1000,
      });

      // Calculate analytics
      const totalTokens = usage.reduce((sum, item: any) => sum + (item.totalTokens || 0), 0);
      const totalCost = usage.reduce((sum, item: any) => sum + (item.costEstimate || 0), 0);
      const uniqueUsers = new Set(usage.map((item: any) => item.userId)).size;
      
      const operationStats = usage.reduce((acc: any, item: any) => {
        const op = item.operationType || 'unknown';
        if (!acc[op]) {
          acc[op] = { count: 0, tokens: 0, cost: 0 };
        }
        acc[op].count++;
        acc[op].tokens += item.totalTokens || 0;
        acc[op].cost += item.costEstimate || 0;
        return acc;
      }, {} as any);

      const userStats = usage.reduce((acc: any, item: any) => {
        const uid = item.userId;
        if (!acc[uid]) {
          acc[uid] = { count: 0, tokens: 0, cost: 0 };
        }
        acc[uid].count++;
        acc[uid].tokens += item.totalTokens || 0;
        acc[uid].cost += item.costEstimate || 0;
        return acc;
      }, {} as any);

      // Get top users by usage
      const topUsersList = Object.entries(userStats)
        .sort(([,a], [,b]) => (b as any).tokens - (a as any).tokens)
        .slice(0, 10)
        .map(([userId, stats]) => ({ userId, ...(stats as any) }));

      // Fetch user emails for top users
      const topUsers = await Promise.all(
        topUsersList.map(async (user) => {
          try {
            const userEmail = await dao.getUserEmail(user.userId);
            return { ...user, userEmail };
          } catch {
            return { ...user, userEmail: null };
          }
        })
      );

      // Daily breakdown
      const dailyStats = usage.reduce((acc: any, item: any) => {
        const date = new Date(item.timestamp).toISOString().split('T')[0];
        if (!acc[date]) {
          acc[date] = { tokens: 0, cost: 0, operations: 0 };
        }
        acc[date].tokens += item.totalTokens || 0;
        acc[date].cost += item.costEstimate || 0;
        acc[date].operations++;
        return acc;
      }, {} as any);

      res.json({
        summary: {
          timeframe,
          totalTokens,
          totalCost: Math.round(totalCost * 100) / 100, // Round to 2 decimal places
          uniqueUsers,
          totalOperations: usage.length,
          averageTokensPerOperation: Math.round(totalTokens / Math.max(usage.length, 1))
        },
        operationStats,
        topUsers,
        dailyStats,
        recentUsage: usage.slice(0, 50) // Last 50 operations
      });
    } catch (error) {
      logger.error('Error fetching token analytics:', error);
      res.status(500).json({ code: 'ANALYTICS_ERROR', message: 'Failed to fetch token analytics' });
    }
  });

  // GET /admin/user-token-usage/:userId - Get specific user's token usage
  router.get('/user-token-usage/:userId', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { userId } = req.params;
      const { timeframe = '30d' } = req.query;
      
      let startDate = new Date();
      switch (timeframe) {
        case '1d': startDate.setDate(startDate.getDate() - 1); break;
        case '7d': startDate.setDate(startDate.getDate() - 7); break;
        case '30d': startDate.setDate(startDate.getDate() - 30); break;
        case '90d': startDate.setDate(startDate.getDate() - 90); break;
        default: startDate.setDate(startDate.getDate() - 30);
      }

      // Query user's token usage via DAO
      const usage = await dao.queryUserTokenUsage(userId, startDate);

      const totalTokens = usage.reduce((sum, item: any) => sum + (item.totalTokens || 0), 0);
      const totalCost = usage.reduce((sum, item: any) => sum + (item.costEstimate || 0), 0);

      res.json({
        userId,
        timeframe,
        summary: {
          totalTokens,
          totalCost: Math.round(totalCost * 100) / 100,
          totalOperations: usage.length,
          averageTokensPerOperation: Math.round(totalTokens / Math.max(usage.length, 1))
        },
        usage
      });
    } catch (error) {
      logger.error('Error fetching user token usage:', error);
      res.status(500).json({ code: 'USER_USAGE_ERROR', message: 'Failed to fetch user token usage' });
    }
  });

  // GET /admin/activity-analytics - Get user activity analytics
  router.get('/activity-analytics', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { timeframe = '7d', userId } = req.query;
      
      let startDate = new Date();
      switch (timeframe) {
        case '1d': startDate.setDate(startDate.getDate() - 1); break;
        case '7d': startDate.setDate(startDate.getDate() - 7); break;
        case '30d': startDate.setDate(startDate.getDate() - 30); break;
        case '90d': startDate.setDate(startDate.getDate() - 90); break;
        default: startDate.setDate(startDate.getDate() - 7);
      }

      const startDateStr = startDate.toISOString().split('T')[0];
      
      // Query activityMetrics across all users via DAO
      let rawActivities: any[];
      try {
        rawActivities = await dao.queryActivityMetricsForAdmin(startDateStr, 1000);
      } catch (queryError: any) {
        logger.warn('ActivityMetrics collection group query failed:', queryError.message);
        rawActivities = [];
      }

      // Process lastActivity timestamps
      let activities = rawActivities.map(activity => {
        let lastActivityISO;
        try {
          if (activity.lastActivity && typeof activity.lastActivity.toDate === 'function') {
            lastActivityISO = activity.lastActivity.toDate().toISOString();
          } else if (activity.lastActivity instanceof Date) {
            lastActivityISO = activity.lastActivity.toISOString();
          } else if (typeof activity.lastActivity === 'string') {
            lastActivityISO = new Date(activity.lastActivity).toISOString();
          } else {
            lastActivityISO = new Date().toISOString();
          }
        } catch (error) {
          logger.warn('Error parsing lastActivity for activity doc', { docId: activity.id, error });
          lastActivityISO = new Date().toISOString();
        }

        return {
          ...activity,
          lastActivity: lastActivityISO
        };
      }) as any[];

      // Filter by userId if specified (since we can't do it in the query)
      if (userId) {
        activities = activities.filter((activity: any) => activity.userId === userId);
      }

      // Sort by date manually since we removed orderBy from the query
      activities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      // Aggregate analytics
      const totalUsers = new Set(activities.map(a => a.userId)).size;
      const totalActivities = activities.reduce((sum, a) => sum + (a.totalActivities || 0), 0);

      // Activity breakdown
      const activityBreakdown: any = {};
      activities.forEach(activity => {
        if (activity.activities) {
          Object.entries(activity.activities).forEach(([type, count]: [string, any]) => {
            if (!activityBreakdown[type]) {
              activityBreakdown[type] = 0;
            }
            activityBreakdown[type] += count;
          });
        }
      });

      // Daily breakdown
      const dailyBreakdown: any = {};
      activities.forEach(activity => {
        const date = activity.date;
        if (!dailyBreakdown[date]) {
          dailyBreakdown[date] = {
            users: new Set(),
            activities: 0,
            breakdown: {}
          };
        }
        dailyBreakdown[date].users.add(activity.userId);
        dailyBreakdown[date].activities += activity.totalActivities || 0;

        if (activity.activities) {
          Object.entries(activity.activities).forEach(([type, count]: [string, any]) => {
            if (!dailyBreakdown[date].breakdown[type]) {
              dailyBreakdown[date].breakdown[type] = 0;
            }
            dailyBreakdown[date].breakdown[type] += count;
          });
        }
      });

      // Convert sets to counts
      Object.keys(dailyBreakdown).forEach(date => {
        dailyBreakdown[date].users = dailyBreakdown[date].users.size;
      });

      // Top users by activity
      const userActivityTotals: any = {};
      activities.forEach(activity => {
        if (!userActivityTotals[activity.userId]) {
          userActivityTotals[activity.userId] = 0;
        }
        userActivityTotals[activity.userId] += activity.totalActivities || 0;
      });

      const topUsersList = Object.entries(userActivityTotals)
        .sort(([,a], [,b]) => (b as number) - (a as number))
        .slice(0, 10)
        .map(([userId, total]) => ({ userId, totalActivities: total }));

      // Fetch user emails for top users
      const topUsers = await Promise.all(
        topUsersList.map(async (user) => {
          try {
            const userEmail = await dao.getUserEmail(user.userId);
            return { ...user, userEmail };
          } catch {
            return { ...user, userEmail: null };
          }
        })
      );

      res.json({
        summary: {
          timeframe,
          totalUsers,
          totalActivities,
          averageActivitiesPerUser: totalUsers > 0 ? Math.round(totalActivities / totalUsers) : 0
        },
        activityBreakdown,
        dailyBreakdown,
        topUsers
      });
    } catch (error) {
      logger.error('Error fetching activity analytics:', error);
      res.status(500).json({ code: 'ACTIVITY_ANALYTICS_ERROR', message: 'Failed to fetch activity analytics' });
    }
  });

  // GET /admin/platform-analytics - Platform-wide usage analytics (DAU/WAU/MAU, growth, retention, churn)
  router.get('/platform-analytics', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { timeframe = '30d' } = req.query;

      // Calculate date ranges
      const now = new Date();
      const today = now.toISOString().split('T')[0];

      const getDateString = (daysAgo: number): string => {
        const date = new Date();
        date.setDate(date.getDate() - daysAgo);
        return date.toISOString().split('T')[0];
      };

      // Engagement events that define an "active" user
      const ENGAGEMENT_EVENTS = [
        'post_created',
        'analysis_requested',
        'post_scheduled',
        'account_connected',
        'ai_content_generation',
        'ai_analysis',
        'content_generation',
        'scheduled_post_published',
        'post_sync'
      ];

      // Helper function to check if user has meaningful engagement
      const hasEngagement = (activities: Record<string, number> | undefined): boolean => {
        if (!activities) return false;
        return ENGAGEMENT_EVENTS.some(event => (activities[event] || 0) > 0);
      };

      // Determine how many days to look back based on timeframe
      let lookbackDays = 30;
      switch (timeframe) {
        case '7d': lookbackDays = 7; break;
        case '30d': lookbackDays = 30; break;
        case '90d': lookbackDays = 90; break;
        default: lookbackDays = 30;
      }

      const startDateStr = getDateString(lookbackDays);

      // Query activityMetrics for the timeframe via DAO
      let activityDocs: any[];
      try {
        activityDocs = await dao.queryActivityMetricsForAdmin(startDateStr, 5000);
      } catch (queryError: any) {
        logger.warn('Platform analytics activityMetrics query failed:', queryError.message);
        activityDocs = [];
      }

      // Process activity data
      const userActivityByDate: Record<string, Set<string>> = {};
      const featureUsage: Record<string, number> = {};

      activityDocs.forEach(activity => {
        const userId = activity.userId;
        const date = activity.date;

        if (!userId || !date) return;

        // Check for meaningful engagement
        if (hasEngagement(activity.activities)) {
          if (!userActivityByDate[date]) {
            userActivityByDate[date] = new Set();
          }
          userActivityByDate[date].add(userId);
        }

        // Aggregate feature usage
        if (activity.activities) {
          Object.entries(activity.activities).forEach(([type, count]) => {
            featureUsage[type] = (featureUsage[type] || 0) + (count as number);
          });
        }
      });

      // Calculate DAU (today)
      const dauUsers = userActivityByDate[today] || new Set();
      const dau = dauUsers.size;

      // Calculate WAU (last 7 days)
      const wauUsers = new Set<string>();
      for (let i = 0; i < 7; i++) {
        const date = getDateString(i);
        const users = userActivityByDate[date];
        if (users) {
          users.forEach(uid => wauUsers.add(uid));
        }
      }
      const wau = wauUsers.size;

      // Calculate MAU (last 30 days)
      const mauUsers = new Set<string>();
      for (let i = 0; i < 30; i++) {
        const date = getDateString(i);
        const users = userActivityByDate[date];
        if (users) {
          users.forEach(uid => mauUsers.add(uid));
        }
      }
      const mau = mauUsers.size;

      // DAU history for chart (last N days based on timeframe)
      const dauHistory: Array<{ date: string; count: number }> = [];
      for (let i = Math.min(lookbackDays, 30) - 1; i >= 0; i--) {
        const date = getDateString(i);
        const users = userActivityByDate[date];
        dauHistory.push({
          date,
          count: users ? users.size : 0
        });
      }

      // Query users for signup data
      const thirtyDaysAgoDate = new Date();
      thirtyDaysAgoDate.setDate(thirtyDaysAgoDate.getDate() - 30);

      let userDocsArray: any[];
      try {
        userDocsArray = await dao.queryUsersForAdmin(['createdAt', 'email']);
      } catch (queryError: any) {
        logger.warn('Platform analytics users query failed:', queryError.message);
        userDocsArray = [];
      }

      const totalUsers = userDocsArray.length;
      const signupsByDate: Record<string, number> = {};
      let newSignupsToday = 0;
      let newSignupsThisWeek = 0;
      let newSignupsThisMonth = 0;

      userDocsArray.forEach(userData => {
        if (userData.createdAt) {
          let createdDate: Date;
          try {
            createdDate = userData.createdAt.toDate ? userData.createdAt.toDate() : new Date(userData.createdAt);
          } catch {
            return;
          }

          const dateStr = createdDate.toISOString().split('T')[0];
          signupsByDate[dateStr] = (signupsByDate[dateStr] || 0) + 1;

          const daysDiff = Math.floor((now.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24));
          if (daysDiff === 0) newSignupsToday++;
          if (daysDiff < 7) newSignupsThisWeek++;
          if (daysDiff < 30) newSignupsThisMonth++;
        }
      });

      // Signup history for chart
      const signupHistory: Array<{ date: string; count: number }> = [];
      for (let i = Math.min(lookbackDays, 30) - 1; i >= 0; i--) {
        const date = getDateString(i);
        signupHistory.push({
          date,
          count: signupsByDate[date] || 0
        });
      }

      // Calculate retention (simplified - Day 1, 7, 30 retention for recent cohorts)
      // Get users who signed up 30+ days ago for D30 retention
      const cohortStart = new Date();
      cohortStart.setDate(cohortStart.getDate() - 37); // Users from 37-30 days ago
      const cohortEnd = new Date();
      cohortEnd.setDate(cohortEnd.getDate() - 30);

      const cohortUsers: string[] = [];
      userDocsArray.forEach(userData => {
        if (userData.createdAt) {
          let createdDate: Date;
          try {
            createdDate = userData.createdAt.toDate ? userData.createdAt.toDate() : new Date(userData.createdAt);
          } catch {
            return;
          }
          if (createdDate >= cohortStart && createdDate <= cohortEnd) {
            cohortUsers.push(userData.id);
          }
        }
      });

      // Check how many cohort users are still active
      let day1Active = 0;
      let day7Active = 0;
      let day30Active = 0;

      if (cohortUsers.length > 0) {
        // Check activity within different time windows
        const recentUsers = new Set<string>();
        for (let i = 0; i < 7; i++) {
          const date = getDateString(i);
          const users = userActivityByDate[date];
          if (users) {
            users.forEach(uid => recentUsers.add(uid));
          }
        }

        cohortUsers.forEach(uid => {
          if (mauUsers.has(uid)) day30Active++;
          if (recentUsers.has(uid)) day7Active++;
          if (dauUsers.has(uid)) day1Active++;
        });
      }

      const cohortSize = cohortUsers.length || 1; // Prevent division by zero
      const retention = {
        day1: Math.round((day1Active / cohortSize) * 100),
        day7: Math.round((day7Active / cohortSize) * 100),
        day30: Math.round((day30Active / cohortSize) * 100)
      };

      // Calculate churn (users active 31-60 days ago but not in last 30 days)
      const previousMAU = new Set<string>();
      for (let i = 30; i < 60; i++) {
        const date = getDateString(i);
        const users = userActivityByDate[date];
        if (users) {
          users.forEach(uid => previousMAU.add(uid));
        }
      }

      let churnedUsers = 0;
      previousMAU.forEach(uid => {
        if (!mauUsers.has(uid)) churnedUsers++;
      });

      // At-risk users: active 8-30 days ago but not in last 7 days
      const midTermActive = new Set<string>();
      for (let i = 7; i < 30; i++) {
        const date = getDateString(i);
        const users = userActivityByDate[date];
        if (users) {
          users.forEach(uid => midTermActive.add(uid));
        }
      }

      let atRiskUsers = 0;
      midTermActive.forEach(uid => {
        if (!wauUsers.has(uid)) atRiskUsers++;
      });

      const churnRate = previousMAU.size > 0
        ? Math.round((churnedUsers / previousMAU.size) * 100)
        : 0;

      // Format feature usage for response
      const formattedFeatureUsage = {
        posts: {
          created: featureUsage['post_created'] || 0,
          scheduled: featureUsage['post_scheduled'] || 0,
          published: featureUsage['scheduled_post_published'] || 0
        },
        aiAnalysis: {
          requested: featureUsage['analysis_requested'] || 0,
          generated: featureUsage['ai_content_generation'] || 0
        },
        accountConnections: featureUsage['account_connected'] || 0,
        contentGeneration: featureUsage['content_generation'] || 0,
        postSync: featureUsage['post_sync'] || 0
      };

      // ============================================
      // ACTIVATION RATE - Users who completed key actions within 7 days of signup
      // ============================================
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

      // Get users who signed up in last 7-30 days (to measure their 7-day activation)
      const activationCohortStart = new Date();
      activationCohortStart.setDate(activationCohortStart.getDate() - 30);
      const activationCohortEnd = new Date();
      activationCohortEnd.setDate(activationCohortEnd.getDate() - 7);

      const activationCohortUsers: Array<{ id: string; createdAt: Date }> = [];
      userDocsArray.forEach(userData => {
        if (userData.createdAt) {
          let createdDate: Date;
          try {
            createdDate = userData.createdAt.toDate ? userData.createdAt.toDate() : new Date(userData.createdAt);
          } catch {
            return;
          }
          if (createdDate >= activationCohortStart && createdDate <= activationCohortEnd) {
            activationCohortUsers.push({ id: userData.id, createdAt: createdDate });
          }
        }
      });

      // Query all platform accounts to check who connected
      const platformCollections = ['threadsAccounts', 'blueskyAccounts', 'facebookPages', 'instagramAccounts'];
      const userPlatforms: Record<string, Set<string>> = {};

      for (const collection of platformCollections) {
        try {
          const accounts = await dao.queryAccountsCollectionGroup(collection, 5000);
          accounts.forEach(account => {
            const userId = account.userId;
            if (userId) {
              if (!userPlatforms[userId]) {
                userPlatforms[userId] = new Set();
              }
              userPlatforms[userId].add(collection.replace('Accounts', '').replace('Pages', ''));
            }
          });
        } catch (err) {
          logger.warn(`Failed to query ${collection}:`, err);
        }
      }

      // Calculate activation metrics
      let activatedAccountConnection = 0;
      let activatedFirstPost = 0;
      let activatedAiUsage = 0;
      let fullyActivated = 0; // All 3 actions

      // Check each user in activation cohort
      for (const user of activationCohortUsers) {
        const hasAccount = userPlatforms[user.id] && userPlatforms[user.id].size > 0;

        // Check activity within 7 days of their signup
        const userSignupDate = user.createdAt;
        const sevenDaysAfterSignup = new Date(userSignupDate);
        sevenDaysAfterSignup.setDate(sevenDaysAfterSignup.getDate() + 7);

        let hasPost = false;
        let hasAiUsage = false;

        // Check their activity metrics for the 7 days after signup
        for (let i = 0; i < 7; i++) {
          const checkDate = new Date(userSignupDate);
          checkDate.setDate(checkDate.getDate() + i);
          const dateStr = checkDate.toISOString().split('T')[0];

          // Find this user's activity on this date
          const userActivity = activityDocs.find(activity =>
            activity.userId === user.id && activity.date === dateStr
          );

          if (userActivity) {
            const activities = userActivity.activities || {};
            if (activities['post_created'] || activities['post_scheduled'] || activities['scheduled_post_published']) {
              hasPost = true;
            }
            if (activities['ai_analysis'] || activities['analysis_requested'] || activities['ai_content_generation']) {
              hasAiUsage = true;
            }
          }
        }

        if (hasAccount) activatedAccountConnection++;
        if (hasPost) activatedFirstPost++;
        if (hasAiUsage) activatedAiUsage++;
        if (hasAccount && hasPost && hasAiUsage) fullyActivated++;
      }

      const activationCohortSize = activationCohortUsers.length || 1;
      const activation = {
        cohortSize: activationCohortUsers.length,
        accountConnection: Math.round((activatedAccountConnection / activationCohortSize) * 100),
        firstPost: Math.round((activatedFirstPost / activationCohortSize) * 100),
        aiUsage: Math.round((activatedAiUsage / activationCohortSize) * 100),
        fullyActivated: Math.round((fullyActivated / activationCohortSize) * 100)
      };

      // ============================================
      // MULTI-PLATFORM ADOPTION
      // ============================================
      const platformCounts = {
        threads: 0,
        bluesky: 0,
        facebook: 0,
        instagram: 0
      };

      const usersByPlatformCount = {
        single: 0,    // 1 platform
        dual: 0,      // 2 platforms
        multi: 0      // 3+ platforms
      };

      const usersWithAccounts = Object.keys(userPlatforms).length;

      Object.entries(userPlatforms).forEach(([userId, platforms]) => {
        const count = platforms.size;
        if (count === 1) usersByPlatformCount.single++;
        else if (count === 2) usersByPlatformCount.dual++;
        else if (count >= 3) usersByPlatformCount.multi++;

        platforms.forEach(platform => {
          const normalizedPlatform = platform.toLowerCase();
          if (normalizedPlatform.includes('thread')) platformCounts.threads++;
          else if (normalizedPlatform.includes('bluesky')) platformCounts.bluesky++;
          else if (normalizedPlatform.includes('facebook')) platformCounts.facebook++;
          else if (normalizedPlatform.includes('instagram')) platformCounts.instagram++;
        });
      });

      const multiPlatform = {
        usersWithAccounts,
        distribution: usersByPlatformCount,
        platforms: platformCounts,
        avgPlatformsPerUser: usersWithAccounts > 0
          ? Math.round(((platformCounts.threads + platformCounts.bluesky + platformCounts.facebook + platformCounts.instagram) / usersWithAccounts) * 10) / 10
          : 0
      };

      res.json({
        activeUsers: {
          dau,
          wau,
          mau,
          dauHistory
        },
        userGrowth: {
          newSignupsToday,
          newSignupsThisWeek,
          newSignupsThisMonth,
          signupHistory,
          totalUsers
        },
        featureUsage: formattedFeatureUsage,
        retention,
        churn: {
          rate: churnRate,
          atRiskUsers,
          churned30Days: churnedUsers
        },
        activation,
        multiPlatform,
        meta: {
          timeframe,
          generatedAt: new Date().toISOString(),
          debug: {
            activityDocsCount: activityDocs.length,
            rawFeatureUsage: featureUsage,
            startDate: startDateStr
          }
        }
      });
    } catch (error) {
      logger.error('Error fetching platform analytics:', error);
      res.status(500).json({ code: 'PLATFORM_ANALYTICS_ERROR', message: 'Failed to fetch platform analytics' });
    }
  });

  // POST /admin/migrate-multi-accounts - Migrate users to multi-account structure
  router.post('/migrate-multi-accounts', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { dryRun = true } = req.body;
      const user = (req as AuthenticatedRequest).user;

      logger.info(`Admin ${user.email} initiated multi-account migration (dryRun: ${dryRun})`);

      const results = await migrateToMultiAccounts(dryRun);

      res.json({
        success: true,
        dryRun,
        results,
        message: dryRun
          ? `Migration preview completed. ${results.accountsMigrated} accounts would be migrated.`
          : `Migration completed successfully. ${results.accountsMigrated} accounts migrated.`
      });
    } catch (error) {
      logger.error('Migration failed:', error);
      res.status(500).json({
        code: 'MIGRATION_ERROR',
        message: 'Migration failed',
        error: error.message
      });
    }
  });

  // POST /admin/rollback-multi-accounts - Rollback multi-account migration
  router.post('/rollback-multi-accounts', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { dryRun = true } = req.body;
      const user = (req as AuthenticatedRequest).user;

      logger.info(`Admin ${user.email} initiated multi-account rollback (dryRun: ${dryRun})`);

      const results = await rollbackMultiAccountMigration(dryRun);

      res.json({
        success: true,
        dryRun,
        results,
        message: dryRun
          ? `Rollback preview completed. ${results.accountsRemoved} accounts would be removed.`
          : `Rollback completed successfully. ${results.accountsRemoved} accounts removed.`
      });
    } catch (error) {
      logger.error('Rollback failed:', error);
      res.status(500).json({
        code: 'ROLLBACK_ERROR',
        message: 'Rollback failed',
        error: error.message
      });
    }
  });

  // GET /admin/users - Search users by email for impersonation
  router.get('/users', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const { email } = req.query;

      if (!email || typeof email !== 'string') {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Email parameter required' });
        return;
      }

      // Search for user by email via DAO
      const users = await dao.searchUsersByEmail(email.toLowerCase());

      if (users.length === 0) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'User not found with that email' });
        return;
      }

      const userData = users[0];

      // Get user's connected Threads accounts from new threadsAccounts collection
      const accounts = await dao.getUserThreadsAccounts(userData.id);

      // Transform to match expected format
      const accountsFormatted = accounts.map(account => ({
        accountId: `${account.userId}_${account.threadsUserId}`,
        threadsUserId: account.threadsUserId,
        handle: account.handle,
        displayName: account.displayName,
        avatarUrl: account.avatarUrl,
        platform: 'threads',
        status: account.status,
        isPrimary: account.isPrimary
      }));

      // Get brand profile if exists via DAO
      let brandProfile = null;
      try {
        brandProfile = await dao.getUserBrandSettings(userData.id);
      } catch (error) {
        logger.warn('Error fetching brand profile:', error);
      }

      res.json({
        userId: userData.id,
        email: userData.email,
        displayName: userData.displayName || 'N/A',
        accounts: accountsFormatted,
        brandProfile: brandProfile,
        subscriptionStatus: userData.subscriptionStatus || 'free',
        createdAt: userData.createdAt?.toDate?.().toISOString() || null
      });
    } catch (error: unknown) {
      logger.error('Error searching users:', error);
      res.status(500).json({
        code: 'SEARCH_ERROR',
        message: 'Failed to search users',
        error: (error as Error).message
      });
    }
  });

  // POST /admin/upload-lead-magnet-pdf - Upload the Social Media Success Kit PDF
  router.post('/upload-lead-magnet-pdf',
    adminRateLimit,
    requireAuth,
    requireAdmin,
    async (req, res): Promise<void> => {
      try {
        // Parse multipart form data using busboy
        const { buffer: fileBuffer, filename: fileName, mimetype } = await parseMultipartForm(req);

        // Validate file type
        if (mimetype !== 'application/pdf') {
          res.status(400).json({
            code: 'INVALID_FILE_TYPE',
            message: 'Only PDF files are allowed'
          });
          return;
        }

        // Validate file size (10MB max)
        const fileSize = fileBuffer.length;
        if (fileSize > 10 * 1024 * 1024) {
          res.status(400).json({
            code: 'FILE_TOO_LARGE',
            message: 'PDF file must be under 10MB'
          });
          return;
        }

        // Upload to Firebase Storage
        const bucket = admin.storage().bucket();
        const storageFileName = 'public/Social-Media-Success-Kit.pdf';
        const file = bucket.file(storageFileName);

        await file.save(fileBuffer, {
          metadata: {
            contentType: 'application/pdf',
            cacheControl: 'public, max-age=31536000',
          },
          public: true,
        });

        // Get public URL
        const publicUrl = `https://storage.googleapis.com/${bucket.name}/${storageFileName}`;

        res.json({
          success: true,
          message: 'PDF uploaded successfully',
          url: publicUrl,
          fileName: fileName,
          size: fileSize
        });
      } catch (error: unknown) {
        const errorMessage = (error as Error).message;

        if (errorMessage === 'No file uploaded') {
          res.status(400).json({
            code: 'NO_FILE_UPLOADED',
            message: 'No PDF file was uploaded'
          });
          return;
        }

        // Log to Slack for critical errors
        const authReq = req as AuthenticatedRequest;
        await sendSlackAlert('SYSTEM_ERROR', {
          userId: authReq.user?.uid,
          userEmail: authReq.user?.email || undefined,
          error: `Lead magnet PDF upload failed: ${errorMessage}`,
          errorCode: 'PDF_UPLOAD_ERROR',
        });

        res.status(500).json({
          code: 'UPLOAD_ERROR',
          message: 'Failed to upload PDF',
          error: errorMessage
        });
      }
    });

  return router;
}
