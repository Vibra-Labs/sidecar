import { getAuth } from 'firebase/auth';
import { applyImpersonationHeader, getApiBaseUrl, HeaderMap } from './api';

// Configuration
const USE_EMULATORS = String(process.env.REACT_APP_USE_EMULATORS).toLowerCase() === 'true';

/** One daily follower count snapshot. */
export interface FollowerSnapshot {
  date: string;
  count: number;
}

export interface FollowerHistory {
  current: number;
  history: FollowerSnapshot[];
  change: number;
  percentChange: number;
  [field: string]: unknown;
}

export interface FollowerGrowthMetrics {
  change: number;
  percentChange: number;
  trend: 'up' | 'down' | 'flat';
  weeklyGrowth: number;
  monthlyGrowth: number;
}

interface RequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeaderMap;
}

// Helper to get auth token
async function getAuthToken(): Promise<string> {
  if (USE_EMULATORS) {
    return 'demo-token';
  }

  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User not authenticated');
  }

  return await user.getIdToken(true);
}

// Default timeout for API requests (10 seconds)
const REQUEST_TIMEOUT_MS = 10000;

// Make authenticated request with timeout
async function makeAuthenticatedRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const token = await getAuthToken();

  const headers = applyImpersonationHeader({
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...options.headers,
  });

  // Create abort controller for timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorData: { error?: string } = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Request failed: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Request timeout - please try again');
    }
    throw error;
  }
}

class FollowerTrackingService {
  /**
   * Get follower history for an account
   * @param accountId - The account ID
   * @param days - Number of days of history to retrieve (default: 30)
   * @param channelType - Channel type ('threads', 'bluesky', 'facebook')
   */
  async getFollowerHistory(accountId: string, days: number = 30, channelType: string | null = null): Promise<FollowerHistory> {
    try {
      let url = `/analytics/followers/history?accountId=${accountId}&days=${days}`;
      if (channelType) {
        url += `&channelType=${channelType}`;
      }
      return await makeAuthenticatedRequest<FollowerHistory>(url);
    } catch (error) {
      console.error('Error getting follower history:', error);
      // Return empty history if error
      return {
        current: 0,
        history: [],
        change: 0,
        percentChange: 0,
      };
    }
  }

  /**
   * Calculate follower growth metrics
   * @param history - Array of follower snapshots
   * @param currentCount - Current follower count
   */
  calculateGrowthMetrics(history: FollowerSnapshot[] | null | undefined, currentCount: number): FollowerGrowthMetrics {
    if (!history || history.length === 0) {
      return {
        change: 0,
        percentChange: 0,
        trend: 'flat',
        weeklyGrowth: 0,
        monthlyGrowth: 0,
      };
    }

    const daysAgo = (date: string): number =>
      Math.floor((Date.now() - new Date(date).getTime()) / (1000 * 60 * 60 * 24));

    // Sort by date descending
    const sorted = [...history].sort((a, b) =>
      new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    // Growth is measured from the oldest snapshot in the period (sorted is newest first)
    const previousCount = sorted[sorted.length - 1]?.count ?? currentCount;
    const change = currentCount - previousCount;
    const percentChange = previousCount > 0
      ? ((change / previousCount) * 100).toFixed(1)
      : 0;

    // Determine trend
    let trend: FollowerGrowthMetrics['trend'] = 'flat';
    if (change > 0) trend = 'up';
    if (change < 0) trend = 'down';

    // Calculate weekly growth (last 7 days)
    const weekAgo = sorted.find((item) => daysAgo(item.date) >= 7);
    const weeklyGrowth = weekAgo ? currentCount - weekAgo.count : change;

    // Calculate monthly growth (last 30 days)
    const monthAgo = sorted.find((item) => daysAgo(item.date) >= 30);
    const monthlyGrowth = monthAgo ? currentCount - monthAgo.count : change;

    return {
      change: parseInt(String(change)),
      percentChange: parseFloat(String(percentChange)),
      trend,
      weeklyGrowth,
      monthlyGrowth,
    };
  }
}

const followerTrackingService = new FollowerTrackingService();
export default followerTrackingService;
