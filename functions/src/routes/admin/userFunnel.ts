/**
 * Admin User Funnel Routes
 *
 * Provides user funnel analytics: signup-to-activation pipeline,
 * ghost user detection, and user-level detail with filtering/pagination.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../../middleware/auth';
import { FirestoreDAO } from '../../dao/firestore';
import { adminRateLimit } from '../../middleware/rateLimiter';
import logger from '../../utils/logger';

interface UserRecord {
  id: string;
  email?: string;
  displayName?: string;
  createdAt?: any;
  lastLoginAt?: any;
  visitCount?: number;
}

interface ClassifiedUser {
  userId: string;
  email: string;
  displayName: string;
  createdAt: string | null;
  lastLoginAt: string | null;
  visitCount: number;
  hasAccount: boolean;
  platforms: string[];
  hasCreatedPost: boolean;
  status: 'ghost' | 'noAccount' | 'inactive' | 'active';
}

type FilterType = 'all' | 'ghost' | 'noAccount' | 'connected' | 'active' | 'inactive';

function parseTimestamp(ts: any): Date | null {
  if (!ts) return null;
  try {
    if (typeof ts.toDate === 'function') return ts.toDate();
    if (ts instanceof Date) return ts;
    if (typeof ts === 'string') return new Date(ts);
    if (typeof ts === 'number') return new Date(ts);
  } catch {
    // fall through
  }
  return null;
}

function toISOStringOrNull(ts: any): string | null {
  const date = parseTimestamp(ts);
  return date ? date.toISOString() : null;
}

export function createUserFunnelRoutes(
  dao: FirestoreDAO,
  requireAdmin: (req: any, res: any, next: any) => Promise<void>
): Router {
  const router = Router();

  // GET /admin/user-funnel
  router.get('/', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const {
        filter = 'all',
        page = '1',
        pageSize = '25',
        sortBy = 'createdAt',
        sortOrder = 'desc',
      } = req.query as Record<string, string>;

      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const pageSizeNum = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 25));
      const validFilter = ['all', 'ghost', 'noAccount', 'connected', 'active', 'inactive'].includes(filter)
        ? filter as FilterType
        : 'all' as FilterType;
      const validSortBy = ['createdAt', 'lastLoginAt', 'visitCount', 'email'].includes(sortBy) ? sortBy : 'createdAt';
      const validSortOrder = sortOrder === 'asc' ? 'asc' : 'desc';

      // 1. Fetch all data in parallel (no N+1 queries)
      const platformCollections = [
        'threadsAccounts',
        'blueskyAccounts',
        'facebookPages',
        'instagramAccounts',
        'mastodonAccounts',
      ];

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const [userDocs, ...platformResults] = await Promise.all([
        dao.queryUsersForAdmin(['createdAt', 'lastLoginAt', 'visitCount', 'email', 'displayName']),
        ...platformCollections.map(collection =>
          dao.queryAccountsCollectionGroup(collection, 10000).catch(err => {
            logger.warn(`Failed to query ${collection}:`, err);
            return [] as any[];
          })
        ),
      ]);

      // Build userId -> Set<platform> map
      const userPlatformsMap = new Map<string, Set<string>>();
      const platformNames = ['threads', 'bluesky', 'facebook', 'instagram', 'mastodon'];
      platformResults.forEach((accounts, index) => {
        const platformName = platformNames[index];
        accounts.forEach((account: any) => {
          const userId = account.userId;
          if (userId) {
            if (!userPlatformsMap.has(userId)) {
              userPlatformsMap.set(userId, new Set());
            }
            userPlatformsMap.get(userId)!.add(platformName);
          }
        });
      });

      // Fetch activity metrics to find post creators
      // Use a wide date range to get all-time post creators
      const postCreators = new Set<string>();
      try {
        const activityDocs = await dao.queryActivityMetricsForAdmin('2020-01-01', 10000);
        activityDocs.forEach(activity => {
          const activities = activity.activities as Record<string, number> | undefined;
          if (activities && (
            (activities['post_created'] || 0) > 0 ||
            (activities['post_scheduled'] || 0) > 0 ||
            (activities['scheduled_post_published'] || 0) > 0
          )) {
            postCreators.add(activity.userId);
          }
        });
      } catch (err) {
        logger.warn('Failed to query activity metrics for funnel:', err);
      }

      // 2. Classify each user
      const now = new Date();
      const thirtyDaysAgoMs = now.getTime() - (30 * 24 * 60 * 60 * 1000);

      const classifiedUsers: ClassifiedUser[] = userDocs.map((user: UserRecord) => {
        const visitCount = user.visitCount || 0;
        const returned = visitCount > 1;
        const hasAccount = userPlatformsMap.has(user.id);
        const platforms = hasAccount ? Array.from(userPlatformsMap.get(user.id)!) : [];
        const hasCreatedPost = postCreators.has(user.id);

        const lastLoginDate = parseTimestamp(user.lastLoginAt);
        const isActive = lastLoginDate ? lastLoginDate.getTime() > thirtyDaysAgoMs : false;

        let status: ClassifiedUser['status'];
        if (visitCount <= 1 && !hasAccount && !hasCreatedPost) {
          status = 'ghost';
        } else if (!hasAccount) {
          status = 'noAccount';
        } else if (!isActive) {
          status = 'inactive';
        } else {
          status = 'active';
        }

        return {
          userId: user.id,
          email: user.email || '',
          displayName: user.displayName || '',
          createdAt: toISOStringOrNull(user.createdAt),
          lastLoginAt: toISOStringOrNull(user.lastLoginAt),
          visitCount,
          hasAccount,
          platforms,
          hasCreatedPost,
          status,
        };
      });

      // 3. Calculate funnel metrics
      const totalSignups = classifiedUsers.length;
      const returnedCount = classifiedUsers.filter(u => u.visitCount > 1).length;
      const connectedAccountCount = classifiedUsers.filter(u => u.hasAccount).length;
      const createdPostCount = classifiedUsers.filter(u => u.hasCreatedPost).length;
      const stillActiveCount = classifiedUsers.filter(u => u.status === 'active').length;
      const ghostCount = classifiedUsers.filter(u => u.status === 'ghost').length;
      const neverConnectedCount = classifiedUsers.filter(u => !u.hasAccount).length;

      const safeTotal = totalSignups || 1;

      // 4. Cohort breakdown
      const cohorts = [
        { label: 'Last 7 days', minDays: 0, maxDays: 7 },
        { label: '7-30 days', minDays: 7, maxDays: 30 },
        { label: '30-90 days', minDays: 30, maxDays: 90 },
        { label: '90+ days', minDays: 90, maxDays: Infinity },
      ];

      const cohortBreakdown = cohorts.map(({ label, minDays, maxDays }) => {
        const cohortUsers = classifiedUsers.filter(u => {
          const createdDate = u.createdAt ? new Date(u.createdAt) : null;
          if (!createdDate) return false;
          const daysAgo = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
          return daysAgo >= minDays && daysAgo < maxDays;
        });

        const cohortTotal = cohortUsers.length || 1;

        return {
          cohort: label,
          totalSignups: cohortUsers.length,
          returned: cohortUsers.filter(u => u.visitCount > 1).length,
          connectedAccount: cohortUsers.filter(u => u.hasAccount).length,
          createdPost: cohortUsers.filter(u => u.hasCreatedPost).length,
          stillActive: cohortUsers.filter(u => u.status === 'active').length,
          ghostCount: cohortUsers.filter(u => u.status === 'ghost').length,
        };
      });

      // 5. Apply filter
      let filteredUsers = classifiedUsers;
      switch (validFilter) {
        case 'ghost':
          filteredUsers = classifiedUsers.filter(u => u.status === 'ghost');
          break;
        case 'noAccount':
          filteredUsers = classifiedUsers.filter(u => !u.hasAccount);
          break;
        case 'connected':
          filteredUsers = classifiedUsers.filter(u => u.hasAccount);
          break;
        case 'active':
          filteredUsers = classifiedUsers.filter(u => u.status === 'active');
          break;
        case 'inactive':
          filteredUsers = classifiedUsers.filter(u => u.status === 'inactive');
          break;
      }

      // 6. Sort
      filteredUsers.sort((a, b) => {
        let valA: any;
        let valB: any;

        switch (validSortBy) {
          case 'email':
            valA = a.email.toLowerCase();
            valB = b.email.toLowerCase();
            break;
          case 'visitCount':
            valA = a.visitCount;
            valB = b.visitCount;
            break;
          case 'lastLoginAt':
            valA = a.lastLoginAt || '';
            valB = b.lastLoginAt || '';
            break;
          case 'createdAt':
          default:
            valA = a.createdAt || '';
            valB = b.createdAt || '';
            break;
        }

        if (valA < valB) return validSortOrder === 'asc' ? -1 : 1;
        if (valA > valB) return validSortOrder === 'asc' ? 1 : -1;
        return 0;
      });

      // 7. Paginate
      const totalCount = filteredUsers.length;
      const totalPages = Math.ceil(totalCount / pageSizeNum);
      const startIndex = (pageNum - 1) * pageSizeNum;
      const paginatedUsers = filteredUsers.slice(startIndex, startIndex + pageSizeNum);

      res.json({
        funnel: {
          totalSignups,
          returned: returnedCount,
          connectedAccount: connectedAccountCount,
          createdPost: createdPostCount,
          stillActive: stillActiveCount,
        },
        funnelRates: {
          returnRate: Math.round((returnedCount / safeTotal) * 100),
          connectionRate: Math.round((connectedAccountCount / safeTotal) * 100),
          postRate: Math.round((createdPostCount / safeTotal) * 100),
          activeRate: Math.round((stillActiveCount / safeTotal) * 100),
        },
        ghostUsers: {
          count: ghostCount,
          percentage: Math.round((ghostCount / safeTotal) * 100),
        },
        neverConnected: {
          count: neverConnectedCount,
          percentage: Math.round((neverConnectedCount / safeTotal) * 100),
        },
        cohortBreakdown,
        userList: {
          page: pageNum,
          pageSize: pageSizeNum,
          totalCount,
          totalPages,
          users: paginatedUsers,
        },
      });
    } catch (error) {
      logger.error('Error fetching user funnel data:', error);
      res.status(500).json({
        code: 'USER_FUNNEL_ERROR',
        message: 'Failed to fetch user funnel data',
      });
    }
  });

  return router;
}
