import React, { useState, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Container,
  Text,
  Group,
  Stack,
  Button,
  Modal,
  NumberInput,
  ActionIcon,
  Skeleton,
  Alert,
  Loader,
  Menu,
  Tooltip as MantineTooltip,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts';
import type { TooltipProps } from 'recharts';
import {
  IconHeart,
  IconMessageCircle,
  IconRepeat,
  IconEye,
  IconExternalLink,
  IconLeaf,
  IconLink,
  IconPencil,
  IconChevronDown,
  IconCheck,
} from '@tabler/icons-react';

import facebookApiService from '../services/facebookApi';
import { channelApiService, CHANNEL_TYPES } from '../services/channelApi';
import type { ChannelAccount } from '../services/channelApi';
import { useAuth } from '../contexts/AuthContext';
import { useAccount } from '../contexts/AccountContext';
import { useBilling } from '../contexts/BillingContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import { useTheme } from '../contexts/ThemeContext';
import evergreenService from '../services/evergreenService';
import aiAnalysisService from '../services/aiAnalysisService';
import analyticsService from '../services/analyticsService';
import followerTrackingService from '../services/followerTracking';
import AIAnalysisDisplay, { AnalysisContent, AnalysisMetadata } from '../components/AIAnalysisDisplay';
import AnalysisHistory from '../components/AnalysisHistory';
import PostingTimeHeatmap, { HeatmapPost, HeatmapSelection } from '../components/PostingTimeHeatmap';
import ChartSkeleton from '../components/ChartSkeleton';
import ConnectionStatusBanner, { SyncError } from '../components/ConnectionStatusBanner';
import { useAccountConnection } from '../hooks/useAccountConnection';
import PlatformMark, { getPlatformName } from '../components/PlatformMark';
import { colors, getChartColors } from '../theme/colors';
import { formatCompact, formatDelta } from '../utils/dashboardInsights';
import {
  getEngagements,
  getPostMetric,
  getNetworkBreakdown,
  rankTopPosts,
  getFirstSentence,
  toPostsCsvRows,
  MetricPost,
} from '../utils/analyticsInsights';
import { downloadCSV } from '../utils/csv';
import type { FollowerHistory, FollowerSnapshot } from '../services/followerTracking';
import type { GeneratedPostInput } from '../services/api';
import { getAppLocale } from '../utils/locale';

type PostMetricKey = 'views' | 'likes' | 'replies' | 'reposts' | 'engagements';
type ChartMetric = PostMetricKey | 'followers';
type Section = 'overview' | 'posts' | 'reports';
/** Days in the selected range, or ALL_TIME. */
type TimeRange = number | 'all';

interface PostMetricValues {
  likes?: number;
  replies?: number;
  reposts?: number;
  views?: number;
  [metric: string]: unknown;
}

/** A published post as loaded for analytics, tagged with its network. */
interface AnalyticsPost extends MetricPost {
  id: string;
  accountId?: string;
  metrics?: PostMetricValues;
}

interface PostTotals {
  posts: number;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  engagements: number;
}

interface DayBucket extends PostTotals {
  label: string;
  postsData: AnalyticsPost[];
}

interface FollowerSeriesPoint {
  label: string;
  followers: number;
}

interface FollowersState {
  current: number;
  startCount: number | null;
  history: FollowerSnapshot[];
  available: boolean;
}

interface PostsModalState {
  title: string;
  posts: AnalyticsPost[];
}

interface ReportState {
  analysis: AnalysisContent;
  metadata?: AnalysisMetadata | null;
}

interface AnalysisHistoryEntry {
  analysis?: AnalysisContent | null;
  accountId?: string;
  postsAnalyzed?: number;
  createdAt?: string | number;
}

interface AnalyticsLocationState {
  aiAnalysis?: AnalysisContent;
  aiMetadata?: AnalysisMetadata;
  generatedContent?: GeneratedPostInput[];
}

/** An account whose posts can be loaded. */
interface PostSourceAccount {
  accountId?: string;
  channelType?: string;
}

interface ChartClickState {
  activePayload?: Array<{ payload?: DayBucket }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_POSTS_FOR_BEST_TIMES = 10;
const TOP_POSTS_PAGE = 5;
const ALL_TIME = 'all';
const RANGE_OPTIONS: number[] = [7, 30, 90];
const FOLLOWER_HISTORY_ALL_TIME_DAYS = 365;
const ANALYSIS_HISTORY_LIMIT = 20;
const EMPTY_FOLLOWERS: FollowersState = { current: 0, startCount: null, history: [], available: false };
const POST_METRICS: PostMetricKey[] = ['views', 'likes', 'replies', 'reposts', 'engagements'];
const SECTIONS: Section[] = ['overview', 'posts', 'reports'];

const H2_STYLE: React.CSSProperties = { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600, color: 'var(--ink)' };
const BIG_NUMBER_STYLE: React.CSSProperties = {
  fontSize: 32, lineHeight: '36px', fontWeight: 650, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--ink)',
};
const TH_STYLE: React.CSSProperties = { padding: '0 0 6px', fontSize: 12, lineHeight: '16px', fontWeight: 500, color: 'var(--ink-muted)', borderBottom: '1px solid var(--line)' };
const TD_STYLE: React.CSSProperties = { padding: '10px 0', borderBottom: '1px solid var(--line)', fontVariantNumeric: 'tabular-nums', color: 'var(--ink)' };

// Local-time YYYY-MM-DD so posts land on the day the user saw them published
const toDateKey = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const formatShortDate = (date: Date): string => date.toLocaleDateString(getAppLocale(), { month: 'short', day: 'numeric' });

const emptyTotals = (): PostTotals =>
  POST_METRICS.reduce<PostTotals>((acc, metric) => ({ ...acc, [metric]: 0 }), { posts: 0 } as PostTotals);

const addPost = (totals: PostTotals, post: AnalyticsPost): void => {
  totals.posts += 1;
  POST_METRICS.forEach((metric) => {
    totals[metric] += getPostMetric(post, metric);
  });
};

const sumPosts = (posts: AnalyticsPost[]): PostTotals => {
  const totals = emptyTotals();
  posts.forEach((post) => addPost(totals, post));
  return totals;
};

// Percent change vs previous period; null when there is nothing to compare against
const getPercentChange = (current: number, previous: number): number | null => {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
};

// Loads the account's post archive back to `since` (null = everything).
async function fetchAccountPosts(account: PostSourceAccount, since: Date | null): Promise<AnalyticsPost[]> {
  const channelType = account.channelType || CHANNEL_TYPES.THREADS;
  const accountId = account.accountId as string;

  if (channelType === CHANNEL_TYPES.FACEBOOK) {
    // Facebook has no paged archive endpoint; accountId format: userId_pageId
    const pageId = (accountId.includes('_') ? accountId.split('_').pop() : accountId) as string;
    const posts = await facebookApiService.getPagePosts(pageId, 100);
    return (posts || [])
      .filter((p) => !since || new Date(p.publishedAt as string) >= since)
      .map((p) => ({ ...p, channelType }));
  }
  const posts = await channelApiService.getAllPosts(channelType, accountId, { since });
  return (posts || []).map((p) => ({ ...p, channelType }) as AnalyticsPost);
}

const ANALYTICS_CACHE_PREFIX = 'sidecar_analytics_posts_';

const getAnalyticsCacheKey = (accountId: string | null | undefined, isAll: boolean, brandId: string | null | undefined): string => {
  if (isAll) return `all_${brandId || 'default'}`;
  return accountId || 'default';
};

const getCachedAnalyticsPosts = (cacheKey: string, accountId?: string | null): AnalyticsPost[] | null => {
  try {
    const raw = localStorage.getItem(`${ANALYTICS_CACHE_PREFIX}${cacheKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.posts) && parsed.posts.length > 0) {
        return parsed.posts as AnalyticsPost[];
      }
    }
    // Fallback: check direct Facebook page posts cache if account is Facebook
    if (accountId) {
      const pageId = accountId.includes('_') ? accountId.split('_').pop() : accountId;
      if (pageId && typeof facebookApiService.getCachedPagePosts === 'function') {
        const fbCached = facebookApiService.getCachedPagePosts(pageId);
        if (fbCached && fbCached.length > 0) {
          return fbCached as AnalyticsPost[];
        }
      }
    }
    return null;
  } catch {
    return null;
  }
};

const setCachedAnalyticsPosts = (cacheKey: string, posts: AnalyticsPost[]): void => {
  try {
    localStorage.setItem(`${ANALYTICS_CACHE_PREFIX}${cacheKey}`, JSON.stringify({ posts, timestamp: Date.now() }));
  } catch (err) {
    console.warn('Failed to cache analytics posts:', err);
  }
};

const SparkIcon = (): JSX.Element => (
  <svg className="sc-spark" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
  </svg>
);

// "▲ 22% vs previous 30 days", or a plain note when there is nothing to compare
export interface DeltaProps {
  pct?: number | null;
  suffix?: string;
  note?: string;
}

function Delta({ pct, suffix, note }: DeltaProps): JSX.Element | null {
  if (pct === null || pct === undefined) {
    return note ? <span className="sc-delta">{note}</span> : null;
  }
  const isUp = pct >= 0;
  return (
    <span className={`sc-delta ${isUp ? 'sc-delta-up' : 'sc-delta-down'}`}>
      {isUp ? '▲' : '▼'} {formatDelta(pct)}{suffix ? ` ${suffix}` : ''}
    </span>
  );
}

export interface TrendStatProps {
  label: string;
  value: React.ReactNode;
  delta?: React.ReactNode;
}

function TrendStat({ label, value, delta }: TrendStatProps): JSX.Element {
  return (
    <div>
      <div className="sc-stat-label">{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        <span style={BIG_NUMBER_STYLE}>{value}</span>
        {delta}
      </div>
    </div>
  );
}

export interface PostRowProps {
  post: AnalyticsPost;
  rank?: number;
  metric?: string;
  metricLabel: string;
  showBreakdown?: boolean;
  onAddToEvergreen?: (post: AnalyticsPost) => void;
}

function PostRow({
  post,
  rank,
  metric = 'engagements',
  metricLabel,
  showBreakdown = false,
  onAddToEvergreen,
}: PostRowProps): JSX.Element {
  const { t } = useTranslation();
  const url = post.url || post.permalink;
  const publishedAt = post.publishedAt ? new Date(post.publishedAt) : null;

  return (
    <div className="sc-qitem" style={{ gridTemplateColumns: rank ? '28px minmax(0, 1fr) auto' : 'minmax(0, 1fr) auto' }}>
      {rank && (
        <span style={{ fontSize: 20, lineHeight: '24px', fontWeight: 650, color: 'var(--ink-muted)' }}>{rank}</span>
      )}
      <div style={{ minWidth: 0 }}>
        <div className="sc-qtext">{post.text || t('analytics.topPosts.noText', 'No text (media post)')}</div>
        <div className="sc-qmeta">
          <PlatformMark channelType={post.channelType} size="sm" />
          {post.accountHandle && <span>{post.accountHandle}</span>}
          {publishedAt && (
            <span>
              {formatShortDate(publishedAt)}
              {showBreakdown && `, ${publishedAt.toLocaleTimeString(getAppLocale(), { hour: 'numeric', minute: '2-digit' })}`}
            </span>
          )}
          {showBreakdown && (
            <>
              <Group gap={4} component="span"><IconHeart size={14} aria-label={t('analytics.charts.labels.likes', 'Likes')} />{post.metrics?.likes || 0}</Group>
              <Group gap={4} component="span"><IconMessageCircle size={14} aria-label={t('analytics.charts.labels.replies', 'Replies')} />{post.metrics?.replies || 0}</Group>
              <Group gap={4} component="span"><IconRepeat size={14} aria-label={t('analytics.charts.labels.reposts', 'Reposts')} />{post.metrics?.reposts || 0}</Group>
              {(post.metrics?.views ?? 0) > 0 && (
                <Group gap={4} component="span"><IconEye size={14} aria-label={t('analytics.charts.labels.views', 'Views')} />{post.metrics?.views?.toLocaleString()}</Group>
              )}
            </>
          )}
          {url && (
            <MantineTooltip label={t('analytics.topPosts.open', 'Open post')}>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                component="a"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('analytics.topPosts.open', 'Open post')}
              >
                <IconExternalLink size={14} />
              </ActionIcon>
            </MantineTooltip>
          )}
          {onAddToEvergreen && (
            <MantineTooltip label={t('analytics.topPosts.addToEvergreen', 'Add to Evergreen library')}>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                onClick={() => onAddToEvergreen(post)}
                aria-label={t('analytics.topPosts.addToEvergreen', 'Add to Evergreen library')}
              >
                <IconLeaf size={14} />
              </ActionIcon>
            </MantineTooltip>
          )}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 16, fontWeight: 650, fontVariantNumeric: 'tabular-nums', color: 'var(--ink)' }}>
          {formatCompact(getPostMetric(post, metric))}
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{metricLabel}</div>
      </div>
    </div>
  );
}

const Analytics = (): JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { selectedAccount, selectedAccountId, accounts, isAllAccounts, selectAccount, refreshAccounts } = useAccount();
  const { isFreeTier } = useBilling();
  const { selectedSetId, selectedSet } = useBrandSets();
  const { colorScheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useMediaQuery('(max-width: 768px)');
  const isDark = colorScheme === 'dark';

  const [posts, setPosts] = useState<AnalyticsPost[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<SyncError | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>(30); // days, or ALL_TIME
  const [section, setSection] = useState<Section>('overview');
  const [topPostsShown, setTopPostsShown] = useState<number>(TOP_POSTS_PAGE);
  const [chartMetric, setChartMetric] = useState<ChartMetric>('engagements');
  const [followers, setFollowers] = useState<FollowersState>(EMPTY_FOLLOWERS);
  const [postsModal, setPostsModal] = useState<PostsModalState | null>(null); // { title, posts }
  const [generateModalOpen, setGenerateModalOpen] = useState<boolean>(false);
  const [postsToGenerate, setPostsToGenerate] = useState<number | string>(5);
  const [generating, setGenerating] = useState<boolean>(false);
  const [report, setReport] = useState<ReportState | null>(null); // { analysis, metadata }
  const [reportLoading, setReportLoading] = useState<boolean>(true);
  const [runningAnalysis, setRunningAnalysis] = useState<boolean>(false);

  const { reconnectAccount } = useAccountConnection({
    onConnected: () => {
      refreshAccounts?.();
      loadPosts();
    },
  });

  const handleReconnect = async (): Promise<void> => {
    if (!isAllAccounts && selectedAccount && selectedAccount.channelType !== 'all') {
      await reconnectAccount(selectedAccount as ChannelAccount);
    } else if (isAllAccounts) {
      const brokenAccount = accounts?.find(
        (a) => a.channelType === 'facebook' || a.status === 'invalid' || a.needsReauth
      );
      if (brokenAccount) {
        await reconnectAccount(brokenAccount);
      } else {
        navigate('/app/settings');
      }
    }
  };

  // Fresh AI analysis / generated ideas handed over from another page
  const locationState = location.state as AnalyticsLocationState | null;
  const handedOverAnalysis = locationState?.aiAnalysis;
  const handedOverMetadata = locationState?.aiMetadata;
  const generatedContent = locationState?.generatedContent || [];

  // In "All Accounts" mode, limit to the selected brand's accounts
  const accountsInBrand = useMemo((): ChannelAccount[] => {
    if (!accounts || accounts.length === 0) return [];
    const slots = selectedSet?.slots as Record<string, string | null> | undefined;
    const brandAccountIds = slots ? Object.values(slots).filter(Boolean) : [];
    if (brandAccountIds.length === 0) return accounts;
    return accounts.filter(
      (acc) => brandAccountIds.includes(acc.accountId as string) || brandAccountIds.includes(acc.id as string)
    );
  }, [accounts, selectedSet]);

  const scopeAccountIds: Array<string | null | undefined> = isAllAccounts
    ? accountsInBrand.map((acc) => acc.accountId)
    : [selectedAccountId].filter(Boolean);

  const loadPosts = async (): Promise<void> => {
    if (!user || (!selectedAccountId && !isAllAccounts)) {
      setLoading(false);
      return;
    }

    const cacheKey = getAnalyticsCacheKey(selectedAccountId, isAllAccounts, selectedSetId);
    const cached = getCachedAnalyticsPosts(cacheKey, selectedAccountId);

    // Fetch the selected period plus the one before it, for the comparison
    const since: Date | null = timeRange === ALL_TIME ? null : new Date(Date.now() - 2 * timeRange * DAY_MS);
    const isFirstLoad = posts.length === 0 && (!cached || cached.length === 0);
    if (isFirstLoad) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      if (isAllAccounts) {
        let anySyncError: SyncError | null = null;
        const results = await Promise.all(
          accountsInBrand.map(async (account: ChannelAccount): Promise<AnalyticsPost[]> => {
            const accCacheKey = String(account.accountId);
            try {
              const accountPosts = await fetchAccountPosts(account, since);
              setCachedAnalyticsPosts(accCacheKey, accountPosts);
              return accountPosts.map((p) => ({ ...p, accountHandle: (account.handle || account.name) as string | undefined }));
            } catch (err) {
              console.error(`Failed to load posts for ${account.handle || account.name}:`, err);
              const errMsg = (err as Error)?.message || '';
              if (/token expired|reconnect/i.test(errMsg)) {
                anySyncError = { code: 'TOKEN_EXPIRED', message: errMsg };
              }
              const accCached = getCachedAnalyticsPosts(accCacheKey, account.accountId as string);
              if (accCached && accCached.length > 0) {
                const filtered = since ? accCached.filter((p) => !p.publishedAt || new Date(p.publishedAt) >= since) : accCached;
                return filtered.map((p) => ({ ...p, accountHandle: (account.handle || account.name) as string | undefined }));
              }
              return [];
            }
          })
        );
        const allPosts = results.flat().filter(Boolean);
        setPosts(allPosts);
        if (allPosts.length > 0) {
          setCachedAnalyticsPosts(cacheKey, allPosts);
        }
        setSyncError(anySyncError);
      } else {
        const accountPosts = await fetchAccountPosts({
          accountId: selectedAccountId as string,
          channelType: selectedAccount?.channelType,
        }, since);
        setPosts(accountPosts || []);
        if (accountPosts && accountPosts.length > 0) {
          setCachedAnalyticsPosts(cacheKey, accountPosts);
        }
        setSyncError(null);
      }
    } catch (err) {
      console.error('Failed to load analytics data:', err);
      const errMsg = (err as Error).message || 'Unknown error';
      const isTokenExpired =
        (err as { code?: string })?.code === 'TOKEN_EXPIRED' ||
        /token expired|reconnect|session has expired/i.test(errMsg);
      const errCode = isTokenExpired ? 'TOKEN_EXPIRED' : ((err as { code?: string })?.code || 'SYNC_FAILED');
      setSyncError({ code: errCode, message: errMsg });

      // Fallback: If we already have posts in state or in cache, render with existing data!
      const fallback = (posts && posts.length > 0) ? posts : cached;
      if (fallback && fallback.length > 0) {
        const filtered = since ? fallback.filter((p) => !p.publishedAt || new Date(p.publishedAt) >= since) : fallback;
        setPosts(filtered);
        setError(null);
      } else {
        setError(errMsg);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadFollowers = async (): Promise<void> => {
    const targets: PostSourceAccount[] = isAllAccounts
      ? accountsInBrand
      : selectedAccountId
        ? [{ accountId: selectedAccountId, channelType: selectedAccount?.channelType || CHANNEL_TYPES.THREADS }]
        : [];
    if (targets.length === 0) {
      setFollowers(EMPTY_FOLLOWERS);
      return;
    }

    const results = await Promise.all(
      targets.map((account) =>
        followerTrackingService
          .getFollowerHistory(
            account.accountId as string,
            timeRange === ALL_TIME ? FOLLOWER_HISTORY_ALL_TIME_DAYS : timeRange,
            account.channelType
          )
          .catch((err: unknown): null => {
            console.error('Failed to load follower data:', err);
            return null;
          })
      )
    );
    const valid = results.filter(
      (r): r is FollowerHistory => Boolean(r && (r.current > 0 || (r.history?.length ?? 0) > 0))
    );
    if (valid.length === 0) {
      setFollowers(EMPTY_FOLLOWERS);
      return;
    }

    const current = valid.reduce((sum, r) => sum + (r.current || 0), 0);
    // Only chart and compare a single account; mixed histories don't line up
    let startCount: number | null = null;
    let history: FollowerSnapshot[] = [];
    if (!isAllAccounts && (valid[0].history?.length ?? 0) > 0) {
      history = [...valid[0].history].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      startCount = history[0]?.count || null;
    }
    setFollowers({ current, startCount, history, available: true });
  };

  // Latest AI analysis for the accounts in view: a fresh hand-over first, else the newest saved one
  const loadLatestReport = async (): Promise<void> => {
    if (handedOverAnalysis) {
      setReport({ analysis: handedOverAnalysis, metadata: handedOverMetadata });
      setReportLoading(false);
      return;
    }
    setReportLoading(true);
    try {
      const result = await aiAnalysisService.getAnalysisHistory(ANALYSIS_HISTORY_LIMIT);
      const history = Array.isArray(result?.history) ? (result.history as AnalysisHistoryEntry[]) : [];
      const latest = history.find((item) => item?.analysis && scopeAccountIds.includes(item.accountId));
      setReport(latest
        ? { analysis: latest.analysis as AnalysisContent, metadata: { postsAnalyzed: latest.postsAnalyzed, generatedAt: latest.createdAt } }
        : null);
    } catch (err) {
      console.error('Failed to load latest AI analysis:', err);
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  };

  useEffect(() => {
    analyticsService.trackPageView('Analytics', '/app/analytics');
  }, []);

  useEffect(() => {
    setTopPostsShown(TOP_POSTS_PAGE);
    loadPosts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, selectedAccountId, isAllAccounts, selectedSetId, timeRange]);

  useEffect(() => {
    loadFollowers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, selectedAccountId, isAllAccounts, selectedSetId, timeRange]);

  useEffect(() => {
    if (!user) return;
    loadLatestReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, selectedAccountId, isAllAccounts, selectedSetId, accountsInBrand.length]);

  const periodData = useMemo(() => {
    const now = Date.now();
    const dated = posts.filter((p) => p.publishedAt);
    const isAllTime = timeRange === ALL_TIME;
    // Only used for ranges; for all time it is NaN and never read
    const rangeDays = timeRange as number;
    const publishedTime = (p: AnalyticsPost): number => new Date(p.publishedAt as string).getTime();
    const oldest = Math.min(now, ...dated.map(publishedTime));
    const days = isAllTime ? Math.max(1, Math.ceil((now - oldest) / DAY_MS) + 1) : rangeDays;
    const currentStart = isAllTime ? 0 : now - rangeDays * DAY_MS;
    const previousStart = now - 2 * rangeDays * DAY_MS;
    const currentPosts = dated.filter((p) => publishedTime(p) >= currentStart);
    const previousPosts = isAllTime ? [] : dated.filter((p) => {
      const time = publishedTime(p);
      return time >= previousStart && time < currentStart;
    });

    // Daily series for the trend chart
    const byDay: Record<string, DayBucket> = {};
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now - i * DAY_MS);
      byDay[toDateKey(date)] = { label: formatShortDate(date), ...emptyTotals(), postsData: [] };
    }
    currentPosts.forEach((post) => {
      const day = byDay[toDateKey(new Date(post.publishedAt as string))];
      if (!day) return;
      addPost(day, post);
      day.postsData.push(post);
    });

    return {
      current: sumPosts(currentPosts),
      previous: sumPosts(previousPosts),
      daily: Object.values(byDay),
      currentPosts,
      topPosts: rankTopPosts(currentPosts),
      networks: getNetworkBreakdown(currentPosts),
      rangeStart: new Date(now - (days - 1) * DAY_MS),
    };
  }, [posts, timeRange]);

  const getAnalysisAccountId = (): string | null | undefined => (isAllAccounts
    ? accountsInBrand[0]?.accountId || (accountsInBrand[0]?.id as string | undefined)
    : selectedAccountId);

  const handleAddToEvergreen = async (post: AnalyticsPost): Promise<void> => {
    try {
      await evergreenService.createEvergreenPost({
        sourcePostId: post.id,
        content: post.text,
        channelType: post.channelType || selectedAccount?.channelType || CHANNEL_TYPES.THREADS,
        accountId: post.accountId || selectedAccountId,
        qualificationMethod: 'manual',
        engagementScore: getEngagements(post),
        engagementMetrics: post.metrics,
      });
      notifications.show({
        title: t('analytics.evergreen.addedTitle', 'Added to Evergreen library'),
        message: t('analytics.evergreen.addedMessage', 'Recycle it manually or turn on auto-recycling in the library.'),
        color: 'green',
      });
    } catch (err) {
      console.error('Failed to add to evergreen:', err);
      notifications.show({
        title: t('analytics.evergreen.failedTitle', 'Could not add post'),
        message: (err as Error).message || t('analytics.evergreen.failedMessage', 'Please try again.'),
        color: 'red',
      });
    }
  };

  const handleChartClick = (data: ChartClickState): void => {
    const day = data?.activePayload?.[0]?.payload;
    if (day && day.posts > 0) {
      setPostsModal({ title: day.label, posts: day.postsData });
    }
  };

  const handleExportCsv = (): void => {
    try {
      const rows = toPostsCsvRows(
        [...periodData.currentPosts].sort(
          (a, b) => new Date(b.publishedAt as string).getTime() - new Date(a.publishedAt as string).getTime()
        )
      );
      downloadCSV(rows, `sidecar-analytics-${toDateKey(new Date())}.csv`);
      analyticsService.trackButtonClick('analytics_export_csv');
    } catch (err) {
      console.error('CSV export failed:', err);
      notifications.show({
        title: t('analytics.export.failedTitle', 'Export failed'),
        message: t('analytics.export.failedMessage', 'Could not create the CSV file. Please try again.'),
        color: 'red',
      });
    }
  };

  const handleRunAnalysis = async (): Promise<void> => {
    const accountIdToUse = getAnalysisAccountId();
    if (!accountIdToUse) {
      notifications.show({ message: t('analytics.generate.noAccount', 'Select an account first.'), color: 'red' });
      return;
    }
    analyticsService.trackButtonClick('run_ai_analysis_analytics');
    setRunningAnalysis(true);
    try {
      const result = (await aiAnalysisService.generateAIAnalysis(accountIdToUse)) as {
        analysis: AnalysisContent;
        metadata?: AnalysisMetadata;
      };
      setReport({ analysis: result.analysis, metadata: result.metadata });
      analyticsService.trackAIAnalysis('analytics_page', result.metadata?.postsAnalyzed || 0, true);
    } catch (err) {
      console.error('AI analysis error:', err);
      analyticsService.trackAIAnalysis('analytics_page', 0, false);
      notifications.show({
        title: t('analytics.summary.failedTitle', 'Analysis failed'),
        message: (err as Error).message || t('analytics.summary.failedMessage', 'Please try again.'),
        color: 'red',
      });
    } finally {
      setRunningAnalysis(false);
    }
  };

  const handleGenerateContent = async (): Promise<void> => {
    setGenerateModalOpen(false);
    setGenerating(true);
    try {
      const accountIdToUse = getAnalysisAccountId();
      if (!accountIdToUse) {
        throw new Error(t('analytics.generate.noAccount', 'Select an account first.'));
      }

      // NumberInput may hand back a string; the service receives it as-is, as before
      const result = (await aiAnalysisService.generateAIAnalysisWithContent(
        accountIdToUse, postsToGenerate as number, {}, selectedSetId
      )) as { generatedContent?: GeneratedPostInput[] };
      const count = (result.generatedContent?.length || postsToGenerate) as number;
      analyticsService.trackContentGeneration(count, 'ai_generated_from_analysis', true);

      notifications.show({
        title: t('analytics.generate.successTitle', 'Post ideas ready'),
        message: t('analytics.generate.successMessage', '{{count}} ideas were added to your Queue.', { count }),
        color: 'green',
      });
      navigate('/app/queue', { state: { generatedContent: result.generatedContent, switchToGenerated: true } });
    } catch (err) {
      console.error('Content generation error:', err);
      notifications.show({
        title: t('analytics.generate.failedTitle', 'Generation failed'),
        message: (err as Error).message || t('analytics.generate.failedMessage', 'Please try again.'),
        color: 'red',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleUpgradeClick = (): void => {
    analyticsService.trackUpgradePrompt('analysis_generate_content');
    navigate('/app/upgrade');
  };

  const handleGenerateClick = (): void => {
    analyticsService.trackButtonClick('generate_content_from_analysis');
    setGenerateModalOpen(true);
  };

  // --- Render states ---

  if (loading) {
    return (
      <Container size={1200} px={0}>
        <Skeleton height={34} width={160} mb="lg" />
        <Skeleton height={40} mb="lg" radius="md" />
        <ChartSkeleton height="260px" showLegend={false} />
      </Container>
    );
  }

  if (error) {
    const isTokenExpired =
      syncError?.code === 'TOKEN_EXPIRED' ||
      /token expired|reconnect|session has expired/i.test(error);

    return (
      <Container size={1200} px={0}>
        <div className="sc-empty" style={{ maxWidth: 480, margin: '32px auto 0' }}>
          <Stack align="center" gap="sm">
            <Text fw={600}>
              {isTokenExpired
                ? t('analytics.errors.expiredTitle', 'Account needs reconnection')
                : t('analytics.errors.title', 'Could not load analytics')}
            </Text>
            <Text size="sm" c="dimmed" ta="center">{t('analytics.errors.loading', { error })}</Text>
            <Group gap="sm">
              {isTokenExpired && (
                <Button color="orange" onClick={handleReconnect}>
                  {t('analytics.errors.reconnectAction', 'Reconnect account')}
                </Button>
              )}
              <Button variant={isTokenExpired ? 'default' : 'filled'} onClick={loadPosts}>
                {t('analytics.errors.retry')}
              </Button>
            </Group>
          </Stack>
        </div>
      </Container>
    );
  }

  if (!accounts || accounts.length === 0) {
    return (
      <Container size={1200} px={0}>
        <div className="sc-empty" style={{ maxWidth: 480, margin: '32px auto 0' }}>
          <Stack align="center" gap="sm">
            <Text component="h2" m={0} fz={18} fw={600} ta="center">{t('analytics.emptyStates.noAccounts.title')}</Text>
            <Text size="sm" c="dimmed" ta="center">
              {t('analytics.emptyStates.noAccounts.connect', 'Connect a social account to see views, engagement and follower growth.')}
            </Text>
            <Button leftSection={<IconLink size={16} />} onClick={() => navigate('/app/dashboard')}>
              {t('analytics.emptyStates.noAccounts.connectAction', 'Connect an account')}
            </Button>
          </Stack>
        </div>
      </Container>
    );
  }

  if (posts.length === 0 && timeRange === ALL_TIME) {
    return (
      <Container size={1200} px={0}>
        <Stack gap={24}>
          {syncError && (
            <ConnectionStatusBanner
              account={selectedAccount && selectedAccount.channelType !== 'all' ? selectedAccount : null}
              syncError={syncError}
              onReconnect={handleReconnect}
            />
          )}
          <div className="sc-empty" style={{ maxWidth: 480, margin: '32px auto 0' }}>
            <Stack align="center" gap="sm">
              <Text component="h2" m={0} fz={18} fw={600} ta="center">
                {syncError ? t('analytics.errors.expiredTitle', 'Account needs reconnection') : t('analytics.emptyStates.noPosts.title', 'No posts yet')}
              </Text>
              <Text size="sm" c="dimmed" ta="center">
                {syncError
                  ? t('analytics.emptyStates.noPosts.expiredDescription', 'We could not fetch your posts because your connection expired. Reconnect your account to sync.')
                  : t('analytics.emptyStates.noPosts.description', 'Once this account has published posts, their views and engagement show up here.')}
              </Text>
              {syncError ? (
                <Button color="orange" onClick={handleReconnect}>
                  {t('analytics.errors.reconnectAction', 'Reconnect account')}
                </Button>
              ) : (
                <Button leftSection={<IconPencil size={16} />} onClick={() => navigate('/app/queue')}>
                  {t('analytics.emptyStates.noPosts.action', 'Create a post')}
                </Button>
              )}
            </Stack>
          </div>
        </Stack>
      </Container>
    );
  }

  const { current, previous, daily, currentPosts, topPosts, networks, rangeStart } = periodData;
  const isAllTime = timeRange === ALL_TIME;
  const hasViews = current.views > 0 || previous.views > 0;
  const followerChange = followers.startCount ? getPercentChange(followers.current, followers.startCount) : null;

  const chartColors = getChartColors(colorScheme);
  const lineColor = isDark ? colors.primary[400] : chartColors.primary;

  const metricLabels: Record<ChartMetric, string> = {
    engagements: t('analytics.charts.labels.engagements', 'Engagements'),
    views: t('analytics.charts.labels.views', 'Views'),
    replies: t('analytics.charts.labels.replies', 'Replies'),
    reposts: t('analytics.charts.labels.reposts', 'Reposts'),
    likes: t('analytics.charts.labels.likes', 'Likes'),
    followers: t('analytics.charts.labels.followers', 'Followers'),
  };
  const metricOptions = [
    'engagements',
    hasViews && 'views',
    'replies',
    'reposts',
    'likes',
    followers.available && 'followers',
  ].filter(Boolean) as ChartMetric[];
  const activeMetric = metricOptions.includes(chartMetric) ? chartMetric : 'engagements';
  const isFollowerMetric = activeMetric === 'followers';
  // Totals have no 'followers' key; reading it gives undefined, as before
  const metricTotal = (totals: PostTotals): number => (totals as unknown as Record<string, number>)[activeMetric];

  const scopeAccounts = (isAllAccounts ? accountsInBrand : [selectedAccount].filter(Boolean)) as Array<{ channelType?: string }>;
  const networkCount = new Set(scopeAccounts.map((acc) => acc.channelType || CHANNEL_TYPES.THREADS)).size || 1;
  const rangeText = isAllTime
    ? t('analytics.header.allTimeRange', { defaultValue: 'All time, since {{date}}', date: formatShortDate(rangeStart) })
    : t('analytics.header.range', {
        defaultValue: '{{start}} to {{end}}',
        start: formatShortDate(rangeStart),
        end: formatShortDate(new Date()),
      });
  const networksText = networkCount === 1
    ? t('analytics.header.oneNetwork', 'across 1 network')
    : t('analytics.header.networks', { defaultValue: 'across {{count}} networks', count: networkCount });
  const vsPrevious: string = t('analytics.metrics.vsPreviousDays', { defaultValue: 'vs previous {{days}} days', days: timeRange });
  const periodNote = isAllTime ? t('analytics.metrics.allTime', 'All time') : t('analytics.metrics.noComparison', 'No previous period to compare');

  const pickerLabel = isAllAccounts
    ? t('analytics.header.allNetworks', 'All networks')
    : selectedAccount?.handle || (selectedAccount as { name?: string } | null)?.name || getPlatformName(selectedAccount?.channelType);

  const followerSeries: FollowerSeriesPoint[] = followers.history.map((point: FollowerSnapshot) => ({
    label: formatShortDate(new Date(point.date)),
    followers: point.count || 0,
  }));
  const chartData: Array<FollowerSeriesPoint | DayBucket> = isFollowerMetric ? followerSeries : daily;
  const canChart = !isFollowerMetric || followerSeries.length > 1;

  const perPost = (totals: PostTotals): number | null => (totals.posts > 0 ? metricTotal(totals) / totals.posts : null);
  const currentPerPost = perPost(current);
  const previousPerPost = perPost(previous);
  const perPostDelta = currentPerPost !== null && previousPerPost !== null ? currentPerPost - previousPerPost : null;

  const summarySentence = report
    ? getFirstSentence(report.analysis?.summary) || t('analytics.summary.ready', 'Your latest AI report is ready.')
    : '';
  const sectionLabels: Record<Section, string> = {
    overview: t('analytics.sections.overview', 'Overview'),
    posts: t('analytics.sections.posts', 'Posts'),
    reports: t('analytics.sections.reports', 'AI reports'),
  };

  const runPrompt = (
    <section
      aria-labelledby="analytics-run-ai"
      className="sc-card"
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, padding: 20 }}
    >
      <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="sc-kicker">
          <SparkIcon />
          <span id="analytics-run-ai">{t('analytics.summary.promptKicker', 'AI report')}</span>
        </div>
        <Text m={0} fz={15} lh="22px" style={{ color: 'var(--ink)' }}>
          {t('analytics.summary.prompt', 'Run an AI analysis of your recent posts to see what is working and what to try next.')}
        </Text>
      </div>
      <Button onClick={handleRunAnalysis} loading={runningAnalysis}>
        {t('analytics.summary.run', 'Run AI analysis')}
      </Button>
    </section>
  );

  const generateAction = isFreeTier ? (
    <Button variant="light" size="xs" onClick={handleUpgradeClick}>
      {t('analysis.upgradeToGenerate', 'Upgrade to generate posts')}
    </Button>
  ) : (
    <Button size="xs" onClick={handleGenerateClick} loading={generating}>
      {t('analysis.generatePosts', 'Generate posts from this')}
    </Button>
  );

  const overview = (
    <>
      {report && (
        <section
          aria-labelledby="analytics-summary"
          className="sc-card"
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 20, padding: 20 }}
        >
          <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="sc-kicker">
              <SparkIcon />
              <span id="analytics-summary">{t('analytics.summary.kicker', 'Your month in a sentence')}</span>
            </div>
            <p style={{ margin: 0, fontSize: 18, lineHeight: '27px', fontWeight: 500, color: 'var(--ink)' }}>{summarySentence}</p>
          </div>
          <Button variant="light" onClick={() => setSection('reports')}>
            {t('analytics.summary.readReport', 'Read the full report')}
          </Button>
        </section>
      )}
      {!report && !reportLoading && runPrompt}

      {/* Metric trend */}
      <section
        aria-labelledby="analytics-trend"
        className="sc-card"
        style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20 }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 id="analytics-trend" style={H2_STYLE}>
            {t('analytics.charts.trend.metricTitle', { defaultValue: '{{metric}} over time', metric: metricLabels[activeMetric] })}
          </h2>
          <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
            <div className="sc-seg" role="group" aria-label={t('analytics.charts.metric', 'Metric')}>
              {metricOptions.map((metric) => (
                <button key={metric} type="button" aria-pressed={activeMetric === metric} onClick={() => setChartMetric(metric)}>
                  {metricLabels[metric]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
          {isFollowerMetric ? (
            <TrendStat
              label={metricLabels.followers}
              value={followers.current.toLocaleString()}
              delta={<Delta pct={followerChange} suffix={t('analytics.metrics.sincePeriodStart', 'since the start of this period')} />}
            />
          ) : (
            <>
              <TrendStat
                label={t('analytics.metrics.total', { defaultValue: 'Total {{metric}}', metric: metricLabels[activeMetric].toLowerCase() })}
                value={formatCompact(metricTotal(current))}
                delta={<Delta pct={isAllTime ? null : getPercentChange(metricTotal(current), metricTotal(previous))} suffix={vsPrevious} note={periodNote} />}
              />
              {currentPerPost !== null && (
                <TrendStat
                  label={t('analytics.metrics.perPost', 'Per post')}
                  value={currentPerPost.toFixed(1)}
                  delta={perPostDelta !== null && !isAllTime && (
                    <span className={`sc-delta ${perPostDelta >= 0 ? 'sc-delta-up' : 'sc-delta-down'}`}>
                      {perPostDelta >= 0 ? '▲' : '▼'} {Math.abs(perPostDelta).toFixed(1)}
                    </span>
                  )}
                />
              )}
              <TrendStat
                label={t('analytics.metrics.posts', 'Posts')}
                value={current.posts.toLocaleString()}
                delta={<Delta pct={isAllTime ? null : getPercentChange(current.posts, previous.posts)} />}
              />
            </>
          )}
        </div>

        {canChart ? (
          <ResponsiveContainer width="100%" height={isMobile ? 200 : 220}>
            <AreaChart
              data={chartData}
              onClick={isFollowerMetric ? undefined : handleChartClick}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              style={{ cursor: isFollowerMetric ? 'default' : 'pointer' }}
            >
              <CartesianGrid stroke={chartColors.grid} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: chartColors.text }}
                tickLine={false}
                axisLine={false}
                minTickGap={32}
              />
              <YAxis
                tick={{ fontSize: 12, fill: chartColors.text }}
                tickLine={false}
                axisLine={false}
                width={40}
                allowDecimals={false}
                tickFormatter={formatCompact}
              />
              <Tooltip
                cursor={{ stroke: chartColors.grid }}
                content={({ active, payload }: TooltipProps<number, string>) => {
                  if (!active || !payload?.length) return null;
                  const point = payload[0].payload as Record<string, number | string>;
                  return (
                    <div style={{ background: 'var(--surface-raised)', border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', padding: '6px 8px', boxShadow: 'var(--shadow-sm)', fontSize: 12, color: 'var(--ink)' }}>
                      <div style={{ fontWeight: 600 }}>{point.label}</div>
                      <div>{metricLabels[activeMetric]}: {(point[activeMetric] || 0).toLocaleString()}</div>
                      {!isFollowerMetric && (
                        <div style={{ color: 'var(--ink-muted)' }}>{t('analytics.metrics.posts', 'Posts')}: {point.posts}</div>
                      )}
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey={activeMetric}
                stroke={lineColor}
                strokeWidth={2.5}
                fill={lineColor}
                fillOpacity={0.12}
                activeDot={{ r: 4 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <Text size="sm" c="dimmed">
            {t('analytics.charts.followersNoHistory', 'Follower history over time is only charted for a single account.')}
          </Text>
        )}
        {!isFollowerMetric && (
          <Text m={0} fz={12} lh="16px" style={{ color: 'var(--ink-muted)' }}>
            {t('analytics.charts.trend.description', 'Per day, by publish date. Click a day to see its posts.')}
          </Text>
        )}
      </section>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
        {/* By network */}
        <section
          aria-labelledby="analytics-networks"
          className="sc-card"
          style={{ flex: '2 1 340px', minWidth: 0, padding: 20 }}
        >
          <h2 id="analytics-networks" style={{ ...H2_STYLE, marginBottom: 8 }}>
            {t('analytics.networks.title', 'By network')}
          </h2>
          {networks.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: 320, borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ ...TH_STYLE, textAlign: 'left' }}>{t('analytics.networks.network', 'Network')}</th>
                    <th scope="col" style={{ ...TH_STYLE, textAlign: 'right' }}>{metricLabels.replies}</th>
                    {hasViews && <th scope="col" style={{ ...TH_STYLE, textAlign: 'right' }}>{metricLabels.views}</th>}
                    <th scope="col" style={{ ...TH_STYLE, textAlign: 'right' }}>{metricLabels.engagements}</th>
                    <th scope="col" style={{ ...TH_STYLE, textAlign: 'right' }}>{t('analytics.metrics.posts', 'Posts')}</th>
                  </tr>
                </thead>
                <tbody>
                  {networks.map((row) => (
                    <tr key={row.channelType}>
                      <th scope="row" style={{ ...TD_STYLE, textAlign: 'left', fontWeight: 400 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <PlatformMark channelType={row.channelType} />
                          {getPlatformName(row.channelType)}
                        </span>
                      </th>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }}>{formatCompact(row.replies)}</td>
                      {hasViews && <td style={{ ...TD_STYLE, textAlign: 'right' }}>{formatCompact(row.views)}</td>}
                      <td style={{ ...TD_STYLE, textAlign: 'right' }}>{formatCompact(row.engagements)}</td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }}>{row.posts.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Text size="sm" c="dimmed">{t('analytics.networks.empty', 'No posts published in this period.')}</Text>
          )}
        </section>

        {/* Top posts */}
        <section
          aria-labelledby="analytics-top-posts"
          className="sc-card"
          style={{ flex: '3 1 420px', minWidth: 0, padding: 0, overflow: 'hidden' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '20px 16px 8px' }}>
            <h2 id="analytics-top-posts" style={H2_STYLE}>{t('analytics.charts.topPosts.title', 'Top posts')}</h2>
            {topPosts.length > 0 && (
              <button type="button" className="sc-link" onClick={() => setSection('posts')}>
                {t('analytics.topPosts.allPosts', 'All posts')}
              </button>
            )}
          </div>
          {topPosts.length > 0 ? (
            topPosts.slice(0, TOP_POSTS_PAGE).map((post, index) => (
              <PostRow key={post.id} post={post} rank={index + 1} metricLabel={metricLabels.engagements.toLowerCase()} />
            ))
          ) : (
            <Text size="sm" c="dimmed" px={16} pb={20}>
              {t('analytics.topPosts.empty', 'No posts published in this period. Try "All time".')}
            </Text>
          )}
        </section>
      </div>
    </>
  );

  const postsSection = (
    <>
      <section aria-labelledby="analytics-all-posts" className="sc-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '20px 16px 8px' }}>
          <h2 id="analytics-all-posts" style={H2_STYLE}>{t('analytics.topPosts.periodTitle', 'Posts in this period')}</h2>
          <Text m={0} fz={13} style={{ color: 'var(--ink-muted)' }}>
            {t('analytics.topPosts.description', 'Ranked by likes + replies + reposts')}
          </Text>
        </div>
        {topPosts.length > 0 ? (
          <>
            {topPosts.slice(0, topPostsShown).map((post, index) => (
              <PostRow
                key={post.id}
                post={post}
                rank={index + 1}
                metricLabel={metricLabels.engagements.toLowerCase()}
                showBreakdown
                onAddToEvergreen={handleAddToEvergreen}
              />
            ))}
            {topPosts.length > topPostsShown && (
              <div style={{ borderTop: '1px solid var(--line)', padding: 8, textAlign: 'center' }}>
                <Button variant="subtle" size="xs" onClick={() => setTopPostsShown((n: number) => n + TOP_POSTS_PAGE * 2)}>
                  {t('analytics.topPosts.showMore', 'Show more ({{count}} more)', { count: topPosts.length - topPostsShown })}
                </Button>
              </div>
            )}
          </>
        ) : (
          <Text size="sm" c="dimmed" px={16} pb={20}>
            {t('analytics.topPosts.empty', 'No posts published in this period. Try "All time".')}
          </Text>
        )}
      </section>

      {/* Best times (uses all loaded posts for a bigger sample) */}
      <PostingTimeHeatmap
        posts={posts as HeatmapPost[]}
        minPostsRequired={MIN_POSTS_FOR_BEST_TIMES}
        onTimeSelect={(slot: HeatmapSelection) => setPostsModal({ title: `${slot.day} ${slot.label}`, posts: slot.posts as AnalyticsPost[] })}
      />
    </>
  );

  const reportsSection = (
    <>
      {report ? (
        <AIAnalysisDisplay
          analysis={report.analysis}
          metadata={report.metadata}
          actions={
            <Group gap="xs" wrap="wrap">
              <Button variant="default" size="xs" onClick={handleRunAnalysis} loading={runningAnalysis}>
                {t('analytics.summary.runAgain', 'Run a new analysis')}
              </Button>
              {generateAction}
            </Group>
          }
        />
      ) : (
        !reportLoading && runPrompt
      )}
      <AnalysisHistory />
    </>
  );

  return (
    <Container size={1200} px={0}>
      <Stack gap={24}>
        {syncError && (
          <ConnectionStatusBanner
            account={selectedAccount && selectedAccount.channelType !== 'all' ? selectedAccount : null}
            syncError={syncError}
            onReconnect={handleReconnect}
          />
        )}
        {/* Header */}
        <Group justify="space-between" align="flex-end" wrap="wrap" gap={16}>
          <div>
            <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em', color: 'var(--ink)' }}>
              {t('analytics.header.title', 'Analytics')}
            </Text>
            <Text m={0} mt={4} fz={15} lh="22px" style={{ color: 'var(--ink-muted)' }}>
              {rangeText}, {networksText}
            </Text>
          </div>
          <Group gap={12} wrap="wrap">
            {refreshing && <Loader size="xs" aria-label={t('analytics.header.refreshing', 'Refreshing')} />}
            <div className="sc-seg" role="group" aria-label={t('analytics.timePeriods.label', 'Date range')}>
              {RANGE_OPTIONS.map((days) => (
                <button key={days} type="button" aria-pressed={timeRange === days} onClick={() => setTimeRange(days)}>
                  {t(`analytics.timePeriods.short${days}`, `${days} days`)}
                </button>
              ))}
              <button type="button" aria-pressed={isAllTime} onClick={() => setTimeRange(ALL_TIME)}>
                {t('analytics.timePeriods.allTime', 'All time')}
              </button>
            </div>
            {accounts.length > 1 && (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <Button variant="default" size="sm" rightSection={<IconChevronDown size={14} />}>
                    {pickerLabel}
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => selectAccount('all')} rightSection={isAllAccounts && <IconCheck size={14} />}>
                    {t('analytics.header.allNetworks', 'All networks')}
                  </Menu.Item>
                  <Menu.Divider />
                  {accounts.map((acc) => (
                    <Menu.Item
                      key={acc.accountId}
                      leftSection={<PlatformMark channelType={acc.channelType} size="sm" />}
                      rightSection={!isAllAccounts && selectedAccountId === acc.accountId && <IconCheck size={14} />}
                      onClick={() => selectAccount(acc.accountId as string)}
                    >
                      {acc.handle || (acc.name as string | undefined) || acc.displayName || getPlatformName(acc.channelType)}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            )}
            <Button variant="subtle" color="gray" size="sm" onClick={handleExportCsv} disabled={currentPosts.length === 0}>
              {t('analytics.export.csv', 'Export CSV')}
            </Button>
          </Group>
        </Group>

        <div className="sc-tabs" role="tablist" aria-label={t('analytics.sections.label', 'Analytics sections')}>
          {SECTIONS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`analytics-tab-${key}`}
              aria-selected={section === key}
              aria-controls="analytics-panel"
              className="sc-tab"
              onClick={() => setSection(key)}
            >
              {key === 'reports' && <span style={{ color: 'var(--accent-ink)', display: 'inline-flex' }}><SparkIcon /></span>}
              {sectionLabels[key]}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id="analytics-panel"
          aria-labelledby={`analytics-tab-${section}`}
          style={{ display: 'flex', flexDirection: 'column', gap: 24 }}
        >
          {generatedContent.length > 0 && (
            <Alert color="violet" variant="light">
              <Group justify="space-between" wrap="wrap" gap="sm">
                <Text size="sm">
                  {t('analytics.generated.ready', '{{count}} post ideas are ready to review.', { count: generatedContent.length })}
                </Text>
                <Button
                  size="xs"
                  variant="light"
                  onClick={() => navigate('/app/queue', { state: { generatedContent, switchToGenerated: true } })}
                >
                  {t('analytics.generated.review', 'Review in Queue')}
                </Button>
              </Group>
            </Alert>
          )}
          {section === 'overview' && overview}
          {section === 'posts' && postsSection}
          {section === 'reports' && reportsSection}
        </div>
      </Stack>

      {/* Posts for a day or time slot */}
      <Modal
        opened={Boolean(postsModal)}
        onClose={() => setPostsModal(null)}
        title={postsModal?.title}
        size="lg"
      >
        {postsModal && postsModal.posts?.length > 0 ? (
          <div style={{ marginInline: -16 }}>
            {postsModal.posts.map((post) => (
              <PostRow key={post.id} post={post} metricLabel={metricLabels.engagements.toLowerCase()} showBreakdown />
            ))}
          </div>
        ) : (
          <Text size="sm" c="dimmed">{t('analytics.postsModal.empty', 'No posts found.')}</Text>
        )}
      </Modal>

      {/* Generate posts from analysis */}
      <Modal
        opened={generateModalOpen}
        onClose={() => setGenerateModalOpen(false)}
        title={t('analysis.generateModal.title', 'Generate posts from this analysis')}
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t('analysis.generateModal.description', 'New post ideas are saved to your Queue so you can edit and schedule them.')}
          </Text>
          <NumberInput
            label={t('analysis.generateModal.count', 'Number of posts')}
            value={postsToGenerate}
            onChange={setPostsToGenerate}
            min={1}
            max={20}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setGenerateModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button onClick={handleGenerateContent} loading={generating}>
              {t('analysis.generateModal.submit', 'Generate')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Container>
  );
};

export default Analytics;
