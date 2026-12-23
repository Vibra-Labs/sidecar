import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Container, Text, Button, Group, Stack, Box, Loader, Skeleton, UnstyledButton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconLink, IconSearch } from '@tabler/icons-react';

import { useFirstTimeUser } from '../hooks/useFirstTimeUser';
import threadsApiService from '../services/threadsApi';
import blueskyApiService from '../services/blueskyApi';
import facebookApiService from '../services/facebookApi';
import aiAnalysisService from '../services/aiAnalysisService';
import analyticsService from '../services/analyticsService';
import { useAuth } from '../contexts/AuthContext';
import { useBilling } from '../contexts/BillingContext';
import { useAccount } from '../contexts/AccountContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import PostCreatorModal from '../components/PostCreatorModal';
import EmptyState from '../components/EmptyState';
import IntroTutorial from '../components/IntroTutorial';
import ConnectionStatusBanner from '../components/ConnectionStatusBanner';
import { CHANNEL_TYPES } from '../services/channelApi';
import type { ChannelAccount } from '../services/channelApi';
import type { ScheduledPost } from '../services/aiAnalysisService';
import type { AllAccountsSelection } from '../contexts/AccountContext';
import type { SyncError } from '../components/ConnectionStatusBanner';
import type { DateInput, MetricPost } from '../utils/analyticsInsights';
import type { PeriodStat, StatMetric } from '../utils/dashboardInsights';
import { needsReconnect } from '../utils/settingsHelpers';
import PlatformMark from '../components/PlatformMark';
import { useAccountConnection } from '../hooks/useAccountConnection';
import {
  getBestWeekday,
  getPeriodStats,
  getDayLabel,
  formatCompact,
  formatDelta,
  getGreeting,
  toSparklinePath,
} from '../utils/dashboardInsights';
import {
  ChannelSelectionModal,
  BlueskyConnectModal,
  MastodonConnectModal,
  TelegramConnectModal,
} from '../components/channels';
import { getAppLocale } from '../utils/locale';

const HOSTING_ORIGIN = process.env.REACT_APP_HOSTING_ORIGIN || 'https://your-project-id.web.app';
const RANGE_OPTIONS = [7, 30, 90];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LIST_LIMIT = 5;
const AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000;

type ViewAccount = ChannelAccount | AllAccountsSelection;

/** A published post, tagged with the account it came from. */
interface DashboardPost extends MetricPost {
  accountHandle?: string;
  channelType?: string;
}

/** A queued post shown under "Up next". */
type UpcomingPost = ScheduledPost & {
  channelType?: string;
  content?: string;
  text?: string;
  mediaUrls?: unknown;
};

interface ComposerTime {
  scheduledDate: string;
}

interface ComposerOptions {
  source: string;
  text?: string;
  time?: ComposerTime | null;
}

/** An OAuth result another tab left in sessionStorage. */
interface StoredOAuthResult {
  timestamp: number;
  profile?: { username?: string };
  message?: string;
}

/** A postMessage from the Threads OAuth popup. */
interface ThreadsAuthMessage {
  type?: string;
  account?: { id?: string };
  message?: string;
}

const toSyncError = (error: unknown): SyncError => {
  const { code, message } = error as SyncError;
  return { code, message };
};

// Auto-sync at most once per hour per account
const canAutoSync = (accountId: string): boolean => {
  try {
    const lastSync = localStorage.getItem(`lastAutoSync_${accountId}`);
    return !lastSync || Date.now() - new Date(lastSync).getTime() >= AUTO_SYNC_INTERVAL_MS;
  } catch (error) {
    console.error('Failed to read auto-sync timestamp:', error);
    return true;
  }
};

const markAutoSynced = (accountId: string): void => {
  try {
    localStorage.setItem(`lastAutoSync_${accountId}`, new Date().toISOString());
  } catch (error) {
    console.error('Failed to save auto-sync timestamp:', error);
  }
};

// Facebook account IDs are stored as userId_pageId
const getFacebookPageId = (accountId: string): string => (accountId.includes('_') ? accountId.split('_').pop() as string : accountId);

// Telegram, Instagram and Mastodon history isn't readable here; only Threads, Bluesky and Facebook are
const fetchAccountPosts = async (account: ViewAccount): Promise<DashboardPost[]> => {
  const accountId = account.accountId as string;
  switch (account.channelType) {
    case CHANNEL_TYPES.THREADS:
      return threadsApiService.getPosts(accountId, 200) as Promise<DashboardPost[]>;
    case CHANNEL_TYPES.BLUESKY:
      return blueskyApiService.getPosts(accountId, 200) as Promise<DashboardPost[]>;
    case CHANNEL_TYPES.FACEBOOK:
      return facebookApiService.getPagePosts(getFacebookPageId(accountId), 200) as Promise<DashboardPost[]>;
    default:
      return [];
  }
};

const VIDEO_URL = /\.(mp4|mov|webm|m4v)(\?|$)/i;

const getThumbnail = (post: UpcomingPost): string | null => {
  const first = Array.isArray(post.mediaUrls) ? post.mediaUrls[0] : null;
  return typeof first === 'string' && !VIDEO_URL.test(first) ? first : null;
};

const formatTime = (value: DateInput): string => new Date(value).toLocaleTimeString(getAppLocale(), { hour: 'numeric', minute: '2-digit' });

// Next calendar date (after today) that falls on `weekday`, at noon
const getNextWeekday = (weekday: number, now: Date = new Date()): Date => {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  const diff = (weekday - date.getDay() + 7) % 7 || 7;
  date.setDate(date.getDate() + diff);
  return date;
};

const isSameDay = (a: DateInput, b: DateInput): boolean => new Date(a).toDateString() === new Date(b).toDateString();

const SparkIcon = (): JSX.Element => (
  <svg className="sc-spark" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
  </svg>
);

export interface StatTileProps {
  label: string;
  stat: PeriodStat;
  rangeDays: number;
}

const StatTile = ({ label, stat, rangeDays }: StatTileProps): JSX.Element => {
  const hasDelta = stat.deltaPct !== null;
  const isUp = hasDelta && (stat.deltaPct as number) >= 0;
  return (
    <div className="sc-stat">
      <div className="sc-stat-label">{label}</div>
      <div className="sc-stat-value">{formatCompact(stat.current)}</div>
      {hasDelta ? (
        <span className={`sc-delta ${isUp ? 'sc-delta-up' : 'sc-delta-down'}`}>
          {isUp ? '▲' : '▼'} {formatDelta(stat.deltaPct as number)} vs previous {rangeDays} days
        </span>
      ) : (
        <span className="sc-delta">Last {rangeDays} days</span>
      )}
      <svg className="sc-spark-line" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
        <path d={toSparklinePath(stat.series)} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
};

const StatSkeleton = (): JSX.Element => (
  <div className="sc-stat">
    <Skeleton height={14} width="40%" />
    <Skeleton height={32} width="60%" my={10} />
    <Skeleton height={12} width="70%" />
    <Skeleton height={32} mt={8} />
  </div>
);

const ListSkeleton = (): JSX.Element => (
  <Stack gap="md" p={16}>
    {[1, 2, 3].map((i) => (
      <Box key={i}>
        <Skeleton height={14} width="90%" mb={6} />
        <Skeleton height={12} width="40%" />
      </Box>
    ))}
  </Stack>
);

const Dashboard = (): JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshSubscription } = useBilling();
  const { currentUser, userProfile } = useAuth();
  const {
    selectedAccountId,
    selectedAccount,
    accounts,
    refreshAccounts,
    isAllAccounts,
    loading: accountsLoading,
  } = useAccount();
  const { selectedSetId, selectedSet } = useBrandSets();
  const { isFirstTime, loading: firstTimeLoading } = useFirstTimeUser();

  const [posts, setPosts] = useState<DashboardPost[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<UpcomingPost[]>([]);
  const [postsLoading, setPostsLoading] = useState<boolean>(false);
  const [scheduledLoading, setScheduledLoading] = useState<boolean>(false);
  const [backgroundSyncing, setBackgroundSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<SyncError | null>(null);
  const [createPostOpen, setCreatePostOpen] = useState<boolean>(false);
  const [introTutorialOpen, setIntroTutorialOpen] = useState<boolean>(false);
  const [rangeDays, setRangeDays] = useState<number>(7);
  const [quickText, setQuickText] = useState<string>('');
  const [composerText, setComposerText] = useState<string>('');
  const [composerTime, setComposerTime] = useState<ComposerTime | null>(null);
  const upgraded = (location.state as { upgraded?: boolean } | null)?.upgraded;

  const connection = useAccountConnection({ onConnected: refreshAccounts });

  // In "All accounts" mode with a brand selected, only show that brand's accounts
  const accountsInView = useMemo((): ViewAccount[] => {
    if (!isAllAccounts) return selectedAccount ? [selectedAccount] : [];
    const brandAccountIds: unknown[] = selectedSet?.slots ? Object.values(selectedSet.slots as Record<string, unknown>).filter(Boolean) : [];
    if (brandAccountIds.length === 0) return accounts;
    return accounts.filter((acc) => brandAccountIds.includes(acc.accountId) || brandAccountIds.includes(acc.id));
  }, [accounts, isAllAccounts, selectedAccount, selectedSet]);

  const hasAccountInView = isAllAccounts || Boolean(selectedAccount);

  // Landing here right after Stripe checkout: refresh entitlements and say what changed
  useEffect(() => {
    if (!upgraded) return;
    refreshSubscription?.();
    notifications.show({
      title: 'Welcome to Professional',
      message: 'Your queue is now unlimited and AI ideas and analyses refill every month.',
      color: 'violet',
      autoClose: 8000,
    });
    navigate(location.pathname, { replace: true, state: {} });
  }, [upgraded, location.pathname, navigate, refreshSubscription]);

  // Page view tracking and OAuth results from mobile redirects
  useEffect(() => {
    if (!currentUser) return;

    analyticsService.trackPageView('Dashboard', '/app/dashboard');
    if (window.gtag) {
      window.gtag('event', 'conversion', { send_to: 'AW-0000000000/your-conversion-label' });
    }
    if (window.amplitude) {
      window.amplitude.track('Dashboard View');
    }

    const urlParams = new URLSearchParams(window.location.search);
    const authError = urlParams.get('auth_error');
    if (authError) {
      console.error('OAuth error:', authError);
      notifications.show({
        title: 'Account connection failed',
        message: decodeURIComponent(authError),
        color: 'red',
        autoClose: 10000,
      });
      window.history.replaceState({}, document.title, '/app/dashboard');
    }

    const authSuccessParams = ['threads_auth', 'facebook_auth', 'mastodon_auth', 'instagram_auth'];
    if (authSuccessParams.some((param) => urlParams.get(param) === 'success')) {
      notifications.show({ title: 'Account connected', message: 'Your account is ready to use.', color: 'green' });
      window.history.replaceState({}, document.title, '/app/dashboard');
      refreshAccounts();
    }

    const readRecentOAuthResult = (key: string): StoredOAuthResult | null => {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      sessionStorage.removeItem(key);
      try {
        const data = JSON.parse(raw) as StoredOAuthResult;
        return Date.now() - data.timestamp < 5 * 60 * 1000 ? data : null;
      } catch (error) {
        console.error(`Error parsing ${key}:`, error);
        return null;
      }
    };

    const oauthSuccess = readRecentOAuthResult('oauthSuccess');
    if (oauthSuccess) {
      const username = oauthSuccess.profile?.username;
      notifications.show({
        title: 'Account connected',
        message: username ? `Connected @${username}.` : 'Your account is ready to use.',
        color: 'green',
      });
      refreshAccounts();
    }

    const oauthError = readRecentOAuthResult('oauthError');
    if (oauthError) {
      notifications.show({
        title: 'Account connection failed',
        message: oauthError.message || 'Could not connect the account. Please try again.',
        color: 'red',
        autoClose: 10000,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  // Show the intro tour once to users who have accounts (synced via Firestore)
  useEffect(() => {
    if (!currentUser || userProfile === null || accounts.length === 0 || introTutorialOpen) return;
    if (userProfile?.introTutorialComplete || userProfile?.introTutorialSkipped) return;
    const timer = setTimeout(() => setIntroTutorialOpen(true), 800);
    return () => clearTimeout(timer);
  }, [currentUser, userProfile, introTutorialOpen, accounts.length]);

  // First-time users with no accounts go through onboarding instead
  useEffect(() => {
    if (!firstTimeLoading && !accountsLoading && isFirstTime && accounts.length === 0) {
      navigate('/app/welcome');
    }
  }, [isFirstTime, firstTimeLoading, accounts, accountsLoading, navigate]);

  // A sync error belongs to one account; don't carry it over when switching
  useEffect(() => {
    setSyncError(null);
  }, [selectedAccountId]);

  // Threads popup OAuth: refresh accounts and start a first sync
  useEffect(() => {
    const onMessage = async (event: MessageEvent): Promise<void> => {
      const allowed = event.origin === window.location.origin || event.origin === HOSTING_ORIGIN;
      if (!allowed) return;
      const data = event?.data as ThreadsAuthMessage | undefined;

      if (data?.type === 'THREADS_AUTH_SUCCESS') {
        try {
          const result = await threadsApiService.getAccounts();
          const threadsAccounts = result?.accounts || [];
          const matched = threadsAccounts.find((a) => a.threadsUserId === data.account?.id) || threadsAccounts[0];
          if (matched) {
            await threadsApiService.syncPosts(matched.accountId, 90);
            notifications.show({ title: 'Syncing posts', message: 'Fetching your recent posts…', color: 'blue' });
          }
        } catch (error) {
          console.warn('Auto-sync after connect failed:', error);
          setSyncError(toSyncError(error));
        }
        refreshAccounts();
      } else if (data?.type === 'THREADS_AUTH_ERROR') {
        notifications.show({
          title: 'Account connection failed',
          message: data.message || 'Could not connect your Threads account. Please try again.',
          color: 'red',
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [refreshAccounts]);

  // Sync Threads/Bluesky in the background so switching accounts stays fast
  const startBackgroundSync = (account: ViewAccount, existingPosts: DashboardPost[]): void => {
    const accountId = account.accountId as string;
    const { channelType } = account;
    const isSyncable = channelType === CHANNEL_TYPES.THREADS || channelType === CHANNEL_TYPES.BLUESKY;
    if (!isSyncable) return;
    if (existingPosts.length > 0 && !canAutoSync(accountId)) return;

    const service = channelType === CHANNEL_TYPES.THREADS ? threadsApiService : blueskyApiService;
    const syncDays = channelType === CHANNEL_TYPES.THREADS ? 90 : 7;

    setBackgroundSyncing(true);
    service
      .syncPosts(accountId, syncDays)
      .then(async () => {
        markAutoSynced(accountId);
        const refreshedPosts = ((await service.getPosts(accountId, 200)) || []) as DashboardPost[];
        analyticsService.trackPostSync(refreshedPosts.length, accountId, true);
        if (refreshedPosts.length > 0) {
          if (channelType === CHANNEL_TYPES.THREADS) {
            analyticsService.trackFunnelAccountConnection('5_first_sync_completed', {
              accountId,
              postCount: refreshedPosts.length,
              status: 'success',
              timestamp: new Date().toISOString(),
            });
          }
          setPosts(refreshedPosts);
        }
      })
      .catch((error: unknown) => {
        console.warn('Background auto-sync failed:', error);
        analyticsService.trackPostSync(0, accountId, false);
        if (channelType === CHANNEL_TYPES.THREADS) {
          setSyncError(toSyncError(error));
        }
      })
      .finally(() => setBackgroundSyncing(false));
  };

  const loadPosts = async (): Promise<void> => {
    setPostsLoading(true);
    try {
      const results = await Promise.all(
        accountsInView.map(async (account) => {
          try {
            const accountPosts = (await fetchAccountPosts(account)) || [];
            return accountPosts.map((p) => ({ ...p, accountHandle: account.handle, channelType: account.channelType }));
          } catch (error) {
            console.error(`Failed to load posts for ${account.handle}:`, error);
            return [];
          }
        })
      );
      const loadedPosts = results.flat();
      setPosts(loadedPosts);

      if (!isAllAccounts && selectedAccount) {
        startBackgroundSync(selectedAccount, loadedPosts);
      }
    } catch (error) {
      console.error('Failed to load posts:', error);
      notifications.show({
        title: 'Could not load posts',
        message: 'Refresh the page to try again.',
        color: 'red',
      });
    } finally {
      setPostsLoading(false);
    }
  };

  const loadScheduledPosts = async (): Promise<void> => {
    setScheduledLoading(true);
    try {
      const accountIdParam = isAllAccounts ? null : selectedAccountId;
      const brandIdParam = isAllAccounts && selectedSetId ? selectedSetId : null;
      const result = await aiAnalysisService.getScheduledPosts(accountIdParam, brandIdParam);
      setScheduledPosts(((result?.posts || []) as UpcomingPost[]).filter((p) => p.status !== 'published'));
    } catch (error) {
      console.error('Failed to load scheduled posts:', error);
      setScheduledPosts([]);
    } finally {
      setScheduledLoading(false);
    }
  };

  // Reload when the selected account or brand changes
  useEffect(() => {
    if (!currentUser || !hasAccountInView) return;
    loadPosts();
    loadScheduledPosts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, selectedAccountId, isAllAccounts, selectedSetId, accountsInView.length]);

  // The sidebar's composer announces new posts so "Up next" stays current
  useEffect(() => {
    const onPostCreated = (): Promise<void> => loadScheduledPosts();
    window.addEventListener('sidecar:post-created', onPostCreated);
    return () => window.removeEventListener('sidecar:post-created', onPostCreated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId, isAllAccounts, selectedSetId]);

  // Re-authorize the selected Threads account (keeps existing data, issues a new token)
  const handleReconnect = async (): Promise<void> => {
    try {
      const result = await threadsApiService.startThreadsAuth(false);
      const authUrl = result?.authUrl || result?.authorizationUrl;
      if (!authUrl) {
        throw new Error('No authorization URL received. Please try again.');
      }
      window.location.href = authUrl;
    } catch (error) {
      console.error('Failed to start reconnection:', error);
      notifications.show({
        title: 'Reconnect failed',
        message: (error instanceof Error && error.message) || 'Could not start the reconnection. Please try again.',
        color: 'red',
      });
    }
  };

  const openComposer = ({ source, text = '', time = null }: ComposerOptions): void => {
    analyticsService.trackFeatureUsage('single_post_create', 'clicked', {
      source,
      account_id: selectedAccountId,
    });
    setComposerText(text);
    setComposerTime(time);
    setCreatePostOpen(true);
  };

  const handleCreatePost = (): void => openComposer({ source: 'dashboard_empty_queue' });

  const handleQuickPost = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    openComposer({ source: 'dashboard_quick_post', text: quickText.trim() });
    setQuickText('');
  };

  const periodStats = useMemo(() => getPeriodStats(posts, rangeDays), [posts, rangeDays]);
  const insight = useMemo(() => getBestWeekday(posts), [posts]);

  const upcomingPosts = useMemo(
    () =>
      [...scheduledPosts]
        .filter((p) => p.scheduledFor)
        .sort((a, b) => new Date(a.scheduledFor as string).getTime() - new Date(b.scheduledFor as string).getTime())
        .slice(0, LIST_LIMIT),
    [scheduledPosts]
  );

  const queuedThisWeek = useMemo(() => {
    const now = Date.now();
    return scheduledPosts.filter((p) => {
      const time = new Date(p.scheduledFor as string).getTime();
      return time >= now && time < now + WEEK_MS;
    }).length;
  }, [scheduledPosts]);

  const insightDate = insight ? getNextWeekday(insight.weekday) : null;
  const insightDayQueued = insightDate ? scheduledPosts.filter((p) => p.scheduledFor && isSameDay(p.scheduledFor, insightDate)).length : 0;

  const getAccount = (accountId: string | undefined): ChannelAccount | undefined => accounts.find((a) => a.accountId === accountId);

  const showNoAccounts = !accountsLoading && accounts.length === 0;
  const firstName = (userProfile?.displayName || currentUser?.displayName || '').split(' ')[0];
  const greeting = firstName ? `${getGreeting()}, ${firstName}` : getGreeting();
  const viewLabel = isAllAccounts
    ? t('dashboard.header.allAccounts', 'All accounts')
    : selectedAccount?.handle
      ? `@${selectedAccount.handle}`
      : null;

  const weekSummary = scheduledLoading
    ? t('dashboard.header.loadingQueue', 'Checking your queue…')
    : queuedThisWeek > 0
      ? t('dashboard.header.queuedThisWeek', {
          defaultValue: '{{count}} posts are queued for the next 7 days.',
          count: queuedThisWeek,
        })
      : t('dashboard.header.nothingQueued', 'Nothing is queued for the next 7 days yet.');

  const statTiles: { key: StatMetric; label: string }[] = [
    { key: 'views', label: t('dashboard.stats.views', 'Views') },
    { key: 'replies', label: t('dashboard.stats.replies', 'Replies') },
    { key: 'reposts', label: t('dashboard.stats.reposts', 'Reposts') },
    { key: 'likes', label: t('dashboard.stats.likes', 'Likes') },
  ];

  return (
    <Container size={1200} px={0}>
      <Stack gap={24}>
        <Group justify="space-between" align="flex-end" wrap="wrap" gap={16}>
          <Box>
            <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
              {greeting}
            </Text>
            <Text m={0} mt={4} fz={15} lh="22px" c="dimmed">
              {hasAccountInView ? weekSummary : viewLabel}
              {hasAccountInView && viewLabel && ` · ${viewLabel}`}
            </Text>
          </Box>
          <Group gap={12} wrap="wrap">
            <Button
              variant="default"
              leftSection={<IconSearch size={16} />}
              rightSection={<span className="sc-kbd">⌘ K</span>}
              onClick={() => window.dispatchEvent(new CustomEvent('sidecar:open-command-palette'))}
              styles={{ root: { color: 'var(--ink-muted)', minWidth: 200 }, inner: { justifyContent: 'space-between' } }}
            >
              {t('dashboard.search', 'Search or jump to')}
            </Button>
            {hasAccountInView && (
              <div className="sc-seg" role="group" aria-label={t('dashboard.dateRange', 'Date range')}>
                {RANGE_OPTIONS.map((days) => (
                  <button key={days} type="button" aria-pressed={rangeDays === days} onClick={() => setRangeDays(days)}>
                    {days} days
                  </button>
                ))}
              </div>
            )}
          </Group>
        </Group>

        {selectedAccount && (
          <ConnectionStatusBanner
            account={selectedAccount}
            syncError={syncError}
            onReconnect={
              (selectedAccount.channelType || CHANNEL_TYPES.THREADS) === CHANNEL_TYPES.THREADS ? handleReconnect : undefined
            }
          />
        )}

        {showNoAccounts && (
          <EmptyState
            icon={IconLink}
            title={t('dashboard.emptyState.noAccounts.title', 'Connect your first account')}
            description={t(
              'dashboard.emptyState.noAccounts.description',
              'Link Threads, Instagram, Facebook, Bluesky, or Mastodon to schedule posts and see how they perform.'
            )}
            actionLabel={t('dashboard.emptyState.noAccounts.action', 'Connect account')}
            onAction={() => connection.openChannelSelect()}
            size="lg"
          />
        )}

        {hasAccountInView && (
          <>
            {/* Quick post */}
            <form
              aria-label={t('dashboard.quickPost.label', 'Quick post')}
              className="sc-card"
              onSubmit={handleQuickPost}
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '12px 12px 12px 20px' }}
            >
              <label htmlFor="quick-post" className="sc-sr-only">
                {t('dashboard.quickPost.question', 'What do you want to post?')}
              </label>
              <input
                id="quick-post"
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder={t(
                  'dashboard.quickPost.placeholder',
                  'What do you want to post? Write once, Sidecar adjusts it for each network.'
                )}
                style={{
                  flex: '1 1 320px',
                  minWidth: 0,
                  height: 44,
                  border: 0,
                  background: 'transparent',
                  font: 'inherit',
                  fontSize: 15,
                  color: 'var(--ink)',
                  outline: 'none',
                }}
              />
              {accountsInView.length > 0 && (
                <span className="sc-pstack">
                  {accountsInView.slice(0, 4).map((account) => (
                    <PlatformMark key={account.accountId} channelType={account.channelType} size="sm" />
                  ))}
                </span>
              )}
              <Button type="submit" variant="light" leftSection={<SparkIcon />}>
                {quickText.trim() ? t('dashboard.quickPost.write', 'Write post') : t('dashboard.quickPost.ideas', 'Get ideas')}
              </Button>
            </form>

            {/* Top insight, computed from synced posts */}
            {insight && (
              <section aria-labelledby="top-insight" className="sc-card" style={{ padding: 20 }}>
                <Group gap={24} align="center" wrap="wrap">
                  <Stack gap={6} style={{ flex: '1 1 280px', minWidth: 0 }}>
                    <div className="sc-kicker">
                      <SparkIcon />
                      <span id="top-insight">{t('dashboard.insight.kicker', 'Top insight')}</span>
                    </div>
                    <Text component="h2" m={0} fz={20} lh="28px" fw={600} style={{ letterSpacing: '-0.01em' }}>
                      {t('dashboard.insight.title', {
                        defaultValue: 'Your {{day}} posts get {{ratio}}x replies',
                        day: insight.weekdayName,
                        ratio: insight.ratio.toFixed(1).replace(/\.0$/, ''),
                      })}
                    </Text>
                    <Text m={0} fz={13} lh="20px" c="dimmed">
                      {t('dashboard.insight.basis', {
                        defaultValue: 'Based on {{count}} posts since {{date}}.',
                        count: insight.postCount,
                        date: insight.since.toLocaleDateString(getAppLocale(), { month: 'long', year: 'numeric' }),
                      })}{' '}
                      {insightDayQueued > 0
                        ? t('dashboard.insight.queued', {
                            defaultValue: '{{count}} queued for next {{day}}.',
                            count: insightDayQueued,
                            day: insight.weekdayName,
                          })
                        : t('dashboard.insight.empty', {
                            defaultValue: 'Nothing is queued for next {{day}} yet.',
                            day: insight.weekdayName,
                          })}
                    </Text>
                    <Box mt={6}>
                      <Button
                        size="sm"
                        onClick={() =>
                          openComposer({ source: 'dashboard_insight', time: { scheduledDate: (insightDate as Date).toISOString() } })
                        }
                      >
                        {t('dashboard.insight.fill', { defaultValue: 'Fill {{day}}', day: insight.weekdayName })}
                      </Button>
                    </Box>
                  </Stack>
                  <Box style={{ flex: '0 1 220px', minWidth: 180 }} aria-hidden="true">
                    <div className="sc-bars">
                      {insight.bars.map((height, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <i key={i} className={height === 1 ? 'on' : undefined} style={{ height: `${Math.round(height * 100)}%` }} />
                      ))}
                    </div>
                    <div className="sc-bars-x">
                      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <span key={i}>{d}</span>
                      ))}
                    </div>
                  </Box>
                </Group>
              </section>
            )}

            {/* Stats for the selected range */}
            <section
              aria-label={t('dashboard.stats.label', 'Stats at a glance')}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}
            >
              {postsLoading
                ? statTiles.map((tile) => <StatSkeleton key={tile.key} />)
                : statTiles.map((tile) => (
                    <StatTile key={tile.key} label={tile.label} stat={periodStats[tile.key]} rangeDays={rangeDays} />
                  ))}
            </section>
            {backgroundSyncing && (
              <Group gap={6} mt={-12}>
                <Loader size={12} />
                <Text fz={13} c="dimmed">
                  {t('dashboard.recent.syncing', 'Syncing your latest posts…')}
                </Text>
              </Group>
            )}

            {/* Up next */}
            <section aria-labelledby="up-next" className="sc-card" style={{ padding: 0 }}>
              <Group justify="space-between" px={16} pt={16} pb={4}>
                <Text component="h2" id="up-next" m={0} fz={16} lh="24px" fw={600}>
                  {t('dashboard.upcoming.title', 'Up next')}
                </Text>
                <UnstyledButton className="sc-link" onClick={() => navigate('/app/queue')}>
                  {t('dashboard.upcoming.viewQueue', 'Open queue')}
                </UnstyledButton>
              </Group>
              {scheduledLoading ? (
                <ListSkeleton />
              ) : upcomingPosts.length === 0 ? (
                <Stack align="flex-start" gap={8} px={16} pt={8} pb={16}>
                  <Text fz={14} c="dimmed">
                    {t('dashboard.upcoming.empty', 'Nothing scheduled yet.')}
                  </Text>
                  <Button variant="light" size="xs" onClick={handleCreatePost}>
                    {t('dashboard.upcoming.schedulePost', 'Schedule a post')}
                  </Button>
                </Stack>
              ) : (
                upcomingPosts.map((post) => {
                  const account = getAccount(post.accountId);
                  const channelType = post.channelType || account?.channelType;
                  const thumbnail = getThumbnail(post);
                  return (
                    <div key={post.id} className="sc-qitem">
                      <span className="sc-qtime">{formatTime(post.scheduledFor as string)}</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="sc-qtext">{post.content || post.text || t('dashboard.noText', 'Media post')}</div>
                        <div className="sc-qmeta">
                          <PlatformMark channelType={channelType} size="sm" />
                          <span>{getDayLabel(post.scheduledFor as string)}</span>
                          {isAllAccounts && account?.handle && <span>@{account.handle}</span>}
                          {post.status === 'failed' && (
                            <span className="sc-badge sc-badge-danger">{t('dashboard.upcoming.failed', 'Failed')}</span>
                          )}
                          {needsReconnect(account as Parameters<typeof needsReconnect>[0]) && (
                            <span className="sc-badge sc-badge-warning">
                              {t('dashboard.upcoming.reconnect', 'Reconnect account')}
                            </span>
                          )}
                        </div>
                      </div>
                      {thumbnail ? <img className="sc-qthumb" src={thumbnail} alt="" loading="lazy" /> : <span />}
                    </div>
                  );
                })
              )}
            </section>
          </>
        )}
      </Stack>

      <PostCreatorModal
        opened={createPostOpen}
        onClose={() => setCreatePostOpen(false)}
        preferredAccountId={selectedAccountId}
        initialText={composerText}
        suggestedTime={composerTime}
        scheduledPosts={scheduledPosts}
        onPostCreated={() => loadScheduledPosts()}
        onOpenBulkUpload={() => {
          setCreatePostOpen(false);
          navigate('/app/queue', { state: { openCSVUpload: true } });
        }}
        onOpenAIGenerate={() => {
          setCreatePostOpen(false);
          navigate('/app/queue', { state: { openAIGenerate: true } });
        }}
      />

      <IntroTutorial
        opened={introTutorialOpen}
        onClose={() => setIntroTutorialOpen(false)}
        onComplete={() => {
          setIntroTutorialOpen(false);
          analyticsService.trackFeatureUsage('intro_tutorial', 'completed', { user_id: currentUser?.uid });
        }}
        onCreatePost={() => {
          setIntroTutorialOpen(false);
          setCreatePostOpen(true);
        }}
      />

      {/* Connection modals for the empty-state CTA */}
      <ChannelSelectionModal
        opened={connection.channelSelectOpen}
        onClose={() => connection.setChannelSelectOpen(false)}
        onChannelSelect={connection.handleChannelSelect}
        limits={connection.channelLimits}
      />
      <BlueskyConnectModal
        opened={connection.blueskyModalOpen}
        onClose={() => connection.setBlueskyModalOpen(false)}
        onConnect={connection.handleConnectBlueskyAccount}
        loading={connection.blueskyConnecting}
      />
      <MastodonConnectModal
        opened={connection.mastodonModalOpen}
        onClose={() => connection.setMastodonModalOpen(false)}
        onConnect={connection.handleConnectMastodonAccount}
        loading={connection.mastodonConnecting}
      />
      <TelegramConnectModal
        opened={connection.telegramModalOpen}
        onClose={() => connection.setTelegramModalOpen(false)}
        onConnect={connection.handleConnectTelegramAccount}
        loading={connection.telegramConnecting}
      />
    </Container>
  );
};

export default Dashboard;
