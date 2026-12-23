import React from 'react';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import Analytics from '../../pages/Analytics';
import { channelApiService } from '../../services/channelApi';
import facebookApiService from '../../services/facebookApi';
import followerTrackingService from '../../services/followerTracking';
import { useAccount } from '../../contexts/AccountContext';
import aiAnalysisService from '../../services/aiAnalysisService';
import { getChartColors } from '../../theme/colors';

const mockUser = { uid: 'u1' };
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../../contexts/BillingContext', () => ({ useBilling: () => ({ isFreeTier: false }) }));
jest.mock('../../contexts/BrandSetContext', () => ({ useBrandSets: () => ({ selectedSetId: null, selectedSet: null }) }));
jest.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ colorScheme: 'light' }) }));
jest.mock('../../contexts/AccountContext', () => ({ useAccount: jest.fn() }));
jest.mock('../../services/channelApi', () => ({
  CHANNEL_TYPES: { THREADS: 'threads', BLUESKY: 'bluesky', FACEBOOK: 'facebook', INSTAGRAM: 'instagram' },
  channelApiService: { getAllPosts: jest.fn() },
}));
jest.mock('../../services/facebookApi', () => ({ __esModule: true, default: { getPagePosts: jest.fn() } }));
jest.mock('../../services/evergreenService', () => ({ __esModule: true, default: { createEvergreenPost: jest.fn() } }));
jest.mock('../../services/followerTracking', () => ({ __esModule: true, default: { getFollowerHistory: jest.fn() } }));
jest.mock('../../services/aiAnalysisService', () => ({
  __esModule: true,
  default: {
    getAnalysisHistory: jest.fn(),
    generateAIAnalysis: jest.fn(),
    generateAIAnalysisWithContent: jest.fn(),
  },
}));
jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: {
    trackPageView: jest.fn(),
    trackUpgradePrompt: jest.fn(),
    trackButtonClick: jest.fn(),
    trackContentGeneration: jest.fn(),
    trackAIAnalysis: jest.fn(),
  },
}));
jest.mock('recharts', () => {
  const Recharts = jest.requireActual('recharts');
  return {
    ...Recharts,
    ResponsiveContainer: ({ children }) => <div style={{ width: 800, height: 300 }}>{children}</div>,
  };
});

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const account = { accountId: 'acc1', channelType: 'threads', handle: 'me' };

const mockAccount = (overrides = {}) => {
  useAccount.mockReturnValue({
    selectedAccount: account,
    selectedAccountId: 'acc1',
    accounts: [account],
    isAllAccounts: false,
    ...overrides,
  });
};

describe('Analytics page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    followerTrackingService.getFollowerHistory.mockResolvedValue({ current: 0, history: [] });
    aiAnalysisService.getAnalysisHistory.mockResolvedValue({ history: [] });
    // theme/colors is mocked globally and CRA resets mock implementations between tests
    getChartColors.mockReturnValue({ primary: '#c2410c', grid: '#e8e4de', text: '#5c5650' });
  });

  test('shows the metric trend with change vs the previous period', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockResolvedValue([
      { id: '1', text: 'Best post', publishedAt: daysAgo(2), metrics: { likes: 10, replies: 5, reposts: 5, views: 1000 } },
      { id: '2', text: 'Older post', publishedAt: daysAgo(40), metrics: { likes: 5, replies: 0, reposts: 5, views: 500 } },
    ]);

    renderWithProviders(<Analytics />);

    // Engagements: 20 now vs 10 in the previous 30 days
    const trend = await screen.findByRole('region', { name: 'analytics.charts.trend.metricTitle' });
    expect(within(trend).getByText('20')).toBeInTheDocument();
    expect(within(trend).getByText(/▲ 100%/)).toBeInTheDocument();
    // Only posts from the current period are ranked
    const topPosts = screen.getByRole('region', { name: 'analytics.charts.topPosts.title' });
    expect(within(topPosts).getByText('Best post')).toBeInTheDocument();
    expect(within(topPosts).queryByText('Older post')).toBeNull();
    // Per-network totals come from real posts
    const networks = screen.getByRole('region', { name: 'analytics.networks.title' });
    expect(within(networks).getByText('Threads')).toBeInTheDocument();
    // Followers unavailable → no follower metric instead of a made-up number
    expect(screen.queryByRole('button', { name: 'analytics.charts.labels.followers' })).toBeNull();
  });

  test('shows the latest AI analysis as a one-sentence summary', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockResolvedValue([]);
    aiAnalysisService.getAnalysisHistory.mockResolvedValue({
      history: [
        { id: 'other', accountId: 'someone-else', analysis: { summary: 'Not this one.' } },
        { id: 'a1', accountId: 'acc1', analysis: { summary: 'Replies are up this month. More detail here.' } },
      ],
    });

    renderWithProviders(<Analytics />);

    expect(await screen.findByText('Replies are up this month.')).toBeInTheDocument();
    expect(screen.queryByText('Not this one.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'analytics.summary.readReport' }));
    expect(screen.getByRole('tab', { name: /analytics.sections.reports/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Replies are up this month. More detail here.')).toBeInTheDocument();
  });

  test('offers to run an AI analysis when none exists, and shows the result', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockResolvedValue([]);
    aiAnalysisService.generateAIAnalysis.mockResolvedValue({
      analysis: { summary: 'Fresh insight. Rest of report.' },
      metadata: { postsAnalyzed: 12 },
    });

    renderWithProviders(<Analytics />);

    fireEvent.click(await screen.findByRole('button', { name: 'analytics.summary.run' }));

    expect(await screen.findByText('Fresh insight.')).toBeInTheDocument();
    expect(aiAnalysisService.generateAIAnalysis).toHaveBeenCalledWith('acc1');
  });

  test('loads only the selected period (plus the previous one for comparison)', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockResolvedValue([]);

    renderWithProviders(<Analytics />);

    await screen.findByText('analytics.topPosts.empty');
    const [channelType, accountId, options] = channelApiService.getAllPosts.mock.calls[0];
    expect(channelType).toBe('threads');
    expect(accountId).toBe('acc1');
    const daysBack = (Date.now() - options.since.getTime()) / (24 * 60 * 60 * 1000);
    expect(Math.round(daysBack)).toBe(60);
  });

  test('"All time" loads the whole archive and shows one next action when there are no posts', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockResolvedValue([]);

    renderWithProviders(<Analytics />);
    await screen.findByText('analytics.topPosts.empty');
    fireEvent.click(screen.getByText('analytics.timePeriods.allTime'));

    expect(await screen.findByText('analytics.emptyStates.noPosts.title')).toBeInTheDocument();
    expect(channelApiService.getAllPosts).toHaveBeenLastCalledWith('threads', 'acc1', { since: null });
    expect(screen.getByRole('button', { name: 'analytics.emptyStates.noPosts.action' })).toBeInTheDocument();
  });

  test('asks to connect an account when none are connected', async () => {
    mockAccount({ selectedAccount: null, selectedAccountId: null, accounts: [] });

    renderWithProviders(<Analytics />);

    await screen.findByText('analytics.emptyStates.noAccounts.title');
    expect(channelApiService.getAllPosts).not.toHaveBeenCalled();
  });

  test('shows a retry option when loading fails', async () => {
    mockAccount();
    channelApiService.getAllPosts.mockRejectedValue(new Error('Network down'));

    renderWithProviders(<Analytics />);

    expect(await screen.findByRole('button', { name: 'analytics.errors.retry' })).toBeInTheDocument();
  });

  test('renders cached analytics and a reconnect banner when Facebook token is expired', async () => {
    const fbAccount = { accountId: 'u1_p1', channelType: 'facebook', name: 'My Page' };
    mockAccount({ selectedAccount: fbAccount, selectedAccountId: 'u1_p1', accounts: [fbAccount] });

    const cachedData = JSON.stringify({
      posts: [
        { id: 'fb1', text: 'Cached FB post', publishedAt: daysAgo(2), metrics: { likes: 10, replies: 2, reposts: 1, views: 100 } },
      ],
      timestamp: Date.now(),
    });
    window.localStorage.getItem.mockImplementation((key) => {
      if (key === 'sidecar_analytics_posts_u1_p1') return cachedData;
      return null;
    });

    const tokenExpiredErr = new Error('Facebook token expired. Please reconnect your Facebook account.');
    tokenExpiredErr.code = 'TOKEN_EXPIRED';
    facebookApiService.getPagePosts.mockRejectedValue(tokenExpiredErr);

    renderWithProviders(<Analytics />);

    // Renders the cached post analytics
    expect(await screen.findByText('Cached FB post')).toBeInTheDocument();

    // Renders the reconnection alert
    expect(screen.getByText(/Your connection expired/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reconnect/i })).toBeInTheDocument();
  });

  test('offers reconnect action when token is expired and no cache exists', async () => {
    const fbAccount = { accountId: 'u1_p1', channelType: 'facebook', name: 'My Page' };
    mockAccount({ selectedAccount: fbAccount, selectedAccountId: 'u1_p1', accounts: [fbAccount] });

    localStorage.removeItem('sidecar_analytics_posts_u1_p1');

    const tokenExpiredErr = new Error('Facebook token expired. Please reconnect your Facebook account.');
    tokenExpiredErr.code = 'TOKEN_EXPIRED';
    facebookApiService.getPagePosts.mockRejectedValue(tokenExpiredErr);

    renderWithProviders(<Analytics />);

    expect(await screen.findByText('analytics.errors.reconnectAction')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'analytics.errors.retry' })).toBeInTheDocument();
  });
});
