import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dashboard from '../../pages/Dashboard';
import { renderWithProviders } from '../utils/setupTestUtils';

// Mock ResizeObserver for charts
class ResizeObserverMock {
  observe() { }
  unobserve() { }
  disconnect() { }
}
global.ResizeObserver = ResizeObserverMock;

// Mock context hooks first
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../../contexts/AccountContext', () => ({
  useAccount: jest.fn(),
}));

jest.mock('../../contexts/BillingContext', () => ({
  useBilling: jest.fn(),
}));

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: jest.fn(),
}));

jest.mock('../../contexts/ImpersonationContext', () => ({
  useImpersonation: jest.fn(),
}));

jest.mock('../../contexts/BrandSetContext', () => ({
  useBrandSets: jest.fn(() => ({
    brandSets: [],
    selectedSetId: null,
    selectedSet: null,
    loading: false,
    error: null,
    canCreateMore: true,
    isAdmin: false,
    selectBrandSet: jest.fn(),
    createBrandSet: jest.fn(),
    updateBrandSet: jest.fn(),
    deleteBrandSet: jest.fn(),
    loadBrandSets: jest.fn(),
  })),
  BrandSetProvider: ({ children }) => children,
}));

jest.mock('../../contexts/CelebrationContext', () => ({
  useCelebration: jest.fn(() => ({
    showCelebration: jest.fn(),
    hideCelebration: jest.fn(),
  })),
}));

jest.mock('../../contexts/LanguageContext', () => ({
  useLanguage: jest.fn(() => ({
    currentLanguage: 'en',
    changeLanguage: jest.fn(),
    t: (key) => key,
    availableLanguages: [{ code: 'en', name: 'English' }],
  })),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }) => children,
}));

// Mock all service dependencies
jest.mock('../../hooks/useFirstTimeUser', () => ({
  useFirstTimeUser: jest.fn(() => ({
    isFirstTime: false,
    loading: false,
    markAsReturningUser: jest.fn(),
  })),
}));

jest.mock('../../hooks/useAccountConnection', () => ({
  useAccountConnection: jest.fn(() => ({
    connectChannel: jest.fn(),
    reconnectAccount: jest.fn(),
    reconnectingAccount: null,
    setReconnectingAccount: jest.fn(),
    connecting: false,
    channelSelectOpen: false,
    setChannelSelectOpen: jest.fn(),
    openChannelSelect: jest.fn(),
    handleChannelSelect: jest.fn(),
    blueskyModalOpen: false,
    setBlueskyModalOpen: jest.fn(),
    blueskyConnecting: false,
    handleConnectBlueskyAccount: jest.fn(),
    mastodonModalOpen: false,
    setMastodonModalOpen: jest.fn(),
    mastodonConnecting: false,
    handleConnectMastodonAccount: jest.fn(),
    telegramModalOpen: false,
    setTelegramModalOpen: jest.fn(),
    telegramConnecting: false,
    handleConnectTelegramAccount: jest.fn(),
    pendingAuth: null,
    logoutModalOpen: false,
    setLogoutModalOpen: jest.fn(),
    handleContinueAuth: jest.fn(),
    channelLimits: {
      bluesky: { current: 0, limit: 1, canAddMore: true },
      instagram: { current: 0, limit: 1, canAddMore: true },
      facebook: { current: 0, limit: 1, canAddMore: true },
      mastodon: { current: 0, limit: 1, canAddMore: true },
      telegram: { current: 0, limit: 1, canAddMore: true },
    },
  })),
}));

jest.mock('../../components/channels', () => ({
  ChannelSelectionModal: () => null,
  BlueskyConnectModal: () => null,
  MastodonConnectModal: () => null,
  TelegramConnectModal: () => null,
}));

jest.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    getAccountGeneratedPosts: jest.fn(),
    saveGeneratedPosts: jest.fn(),
  },
}));

jest.mock('../../services/threadsApi', () => ({
  __esModule: true,
  default: {
    getAccounts: jest.fn(),
    syncPosts: jest.fn(),
    healthCheck: jest.fn(),
    getPosts: jest.fn(),
    startThreadsAuth: jest.fn(),
    exportToCSV: jest.fn(),
  },
}));

jest.mock('../../services/aiAnalysisService', () => ({
  __esModule: true,
  default: {
    generateAIAnalysisWithContent: jest.fn(),
    getScheduledPosts: jest.fn(),
    checkUsageLimits: jest.fn(),
    generateAIAnalysis: jest.fn(),
    generateColdStartContent: jest.fn(),
  },
}));

jest.mock('../../services/cacheService', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    set: jest.fn(),
    getCachedUsageLimits: jest.fn(),
    invalidateAnalysisData: jest.fn(),
    invalidateUserData: jest.fn(),
  },
}));

jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: {
    trackPageView: jest.fn(),
    trackFeatureUsage: jest.fn(),
    trackPostSync: jest.fn(),
  },
}));

jest.mock('../../services/progressTracking', () => ({
  __esModule: true,
  default: {
    createTask: jest.fn(),
    updateTaskProgress: jest.fn(),
  },
}));

jest.mock('../../theme/colors', () => ({
  getThemeColors: jest.fn(() => ({
    text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
    background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a', hover: '#2a2a2a' },
    border: { primary: '#333', secondary: '#555', muted: '#444' },
    accent: { primary: '#6366f1', secondary: '#8b5cf6' },
    shadow: { sm: '0 1px 2px rgba(0,0,0,0.1)', md: '0 4px 6px rgba(0,0,0,0.1)', lg: '0 10px 15px rgba(0,0,0,0.1)' },
  })),
  getChartColors: jest.fn(() => ({
    primary: '#6366f1',
    secondary: '#8b5cf6',
    tertiary: '#ec4899',
    quaternary: '#10b981',
    grid: '#333',
    text: '#fff',
    tooltip: { background: '#1a1a1a', border: '#333' },
  })),
}));

import apiService from '../../services/api';
import threadsApiService from '../../services/threadsApi';
import aiAnalysisService from '../../services/aiAnalysisService';
import cachedAPIService from '../../services/cacheService';
import analyticsService from '../../services/analyticsService';
import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { useBilling } from '../../contexts/BillingContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useImpersonation } from '../../contexts/ImpersonationContext';
import { useCelebration } from '../../contexts/CelebrationContext';
import { useBrandSets } from '../../contexts/BrandSetContext';
import { getThemeColors, getChartColors } from '../../theme/colors';
import { useFirstTimeUser } from '../../hooks/useFirstTimeUser';
import { useAccountConnection } from '../../hooks/useAccountConnection';

describe('Dashboard', () => {
  const mockAccount = {
    accountId: 'acc-123',
    handle: 'testhandle',
    username: 'Test User',
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Configure context hooks
    useAuth.mockReturnValue({
      currentUser: { uid: 'test-user-123', email: 'test@example.com' },
      user: { uid: 'test-user-123', email: 'test@example.com' },
      loading: false,
    });

    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: mockAccount,
      accounts: [mockAccount],
      loading: false,
      selectAccount: jest.fn(),
      refreshAccounts: jest.fn().mockResolvedValue(),
      isAllAccounts: false,
    });

    useBilling.mockReturnValue({
      isPremium: false,
      subscription: null,
      tier: 'free',
      loading: false,
    });

    useTheme.mockReturnValue({
      colorScheme: 'dark',
      toggleColorScheme: jest.fn(),
    });

    useImpersonation.mockReturnValue({
      isImpersonating: false,
      impersonationState: null,
      getTargetUserId: jest.fn().mockReturnValue(null),
    });

    // Configure theme colors mock
    getThemeColors.mockReturnValue({
      text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
      background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a', hover: '#2a2a2a' },
      border: { primary: '#333', secondary: '#555', muted: '#444' },
      accent: { primary: '#6366f1', secondary: '#8b5cf6' },
      shadow: { sm: '0 1px 2px rgba(0,0,0,0.1)', md: '0 4px 6px rgba(0,0,0,0.1)', lg: '0 10px 15px rgba(0,0,0,0.1)' },
    });

    getChartColors.mockReturnValue({
      primary: '#6366f1',
      secondary: '#8b5cf6',
      grid: '#333',
      text: '#fff',
      tooltip: { background: '#1a1a1a', border: '#333' },
    });

    cachedAPIService.getCachedUsageLimits.mockResolvedValue({
      analysis: { allowed: true, remaining: 5, limit: 10 },
      available: true
    });

    threadsApiService.getPosts.mockResolvedValue([]);
    apiService.getAccountGeneratedPosts.mockResolvedValue([]);
    aiAnalysisService.getScheduledPosts.mockResolvedValue({ posts: [] });
    threadsApiService.getAccounts.mockResolvedValue({ accounts: [mockAccount] });
    threadsApiService.healthCheck.mockResolvedValue({ status: 'ok' });

    // Reconfigure useFirstTimeUser (resetMocks clears the jest.mock factory)
    useFirstTimeUser.mockReturnValue({
      isFirstTime: false,
      loading: false,
      markAsReturningUser: jest.fn(),
    });

    // Reconfigure useAccountConnection (resetMocks clears the jest.mock factory)
    useAccountConnection.mockReturnValue({
      connectChannel: jest.fn(),
      reconnectAccount: jest.fn(),
      reconnectingAccount: null,
      setReconnectingAccount: jest.fn(),
      connecting: false,
      channelSelectOpen: false,
      setChannelSelectOpen: jest.fn(),
      openChannelSelect: jest.fn(),
      handleChannelSelect: jest.fn(),
      blueskyModalOpen: false,
      setBlueskyModalOpen: jest.fn(),
      blueskyConnecting: false,
      handleConnectBlueskyAccount: jest.fn(),
      mastodonModalOpen: false,
      setMastodonModalOpen: jest.fn(),
      mastodonConnecting: false,
      handleConnectMastodonAccount: jest.fn(),
      telegramModalOpen: false,
      setTelegramModalOpen: jest.fn(),
      telegramConnecting: false,
      handleConnectTelegramAccount: jest.fn(),
      pendingAuth: null,
      logoutModalOpen: false,
      setLogoutModalOpen: jest.fn(),
      handleContinueAuth: jest.fn(),
      channelLimits: {
        bluesky: { current: 0, limit: 1, canAddMore: true },
        instagram: { current: 0, limit: 1, canAddMore: true },
        facebook: { current: 0, limit: 1, canAddMore: true },
        mastodon: { current: 0, limit: 1, canAddMore: true },
        telegram: { current: 0, limit: 1, canAddMore: true },
      },
    });

    // Ensure CelebrationContext mock is properly configured
    useCelebration.mockReturnValue({
      showCelebration: jest.fn(),
      hideCelebration: jest.fn(),
    });

    // Ensure BrandSetContext mock is properly configured
    useBrandSets.mockReturnValue({
      brandSets: [],
      selectedSetId: null,
      selectedSet: null,
      loading: false,
      error: null,
      canCreateMore: true,
      isAdmin: false,
      limits: { current: 0, max: 3 },
      selectBrandSet: jest.fn(),
      createBrandSet: jest.fn(),
      updateBrandSet: jest.fn(),
      deleteBrandSet: jest.fn(),
      loadBrandSets: jest.fn(),
      assignAccount: jest.fn(),
      removeAccount: jest.fn(),
    });
  });

  it('lists only still-scheduled posts for the selected account', async () => {
    const inOneDay = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [
        { id: 'p1', content: 'Upcoming post text', scheduledFor: inOneDay, status: 'scheduled' },
        { id: 'p2', content: 'Already out', scheduledFor: inOneDay, status: 'published' },
      ],
    });

    renderWithProviders(<Dashboard />);

    expect(await screen.findByText('Upcoming post text')).toBeInTheDocument();
    expect(screen.queryByText('Already out')).not.toBeInTheDocument();
    expect(aiAnalysisService.getScheduledPosts).toHaveBeenCalledWith('acc-123', null);
  });

  it('should show an empty queue message when nothing is scheduled', async () => {
    renderWithProviders(<Dashboard />);

    expect(await screen.findByText('dashboard.upcoming.empty')).toBeInTheDocument();
  });

  it('should show a connect-account empty state when there are no accounts', async () => {
    useAccount.mockReturnValue({
      selectedAccountId: null,
      selectedAccount: null,
      accounts: [],
      loading: false,
      selectAccount: jest.fn(),
      refreshAccounts: jest.fn(),
      isAllAccounts: false,
    });

    renderWithProviders(<Dashboard />);

    expect(await screen.findByText('dashboard.emptyState.noAccounts.title')).toBeInTheDocument();
    expect(aiAnalysisService.getScheduledPosts).not.toHaveBeenCalled();
  });

  it('falls back to the empty queue message when loading fails', async () => {
    aiAnalysisService.getScheduledPosts.mockRejectedValue(new Error('API Error'));
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

    renderWithProviders(<Dashboard />);

    expect(await screen.findByText('dashboard.upcoming.empty')).toBeInTheDocument();
    consoleErrorSpy.mockRestore();
  });

  it('should track the quick post action', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Dashboard />);

    await user.type(await screen.findByLabelText('dashboard.quickPost.question'), 'Hello');
    await user.click(screen.getByRole('button', { name: 'dashboard.quickPost.write' }));

    expect(analyticsService.trackFeatureUsage).toHaveBeenCalledWith(
      'single_post_create',
      'clicked',
      expect.objectContaining({ source: 'dashboard_quick_post', account_id: 'acc-123' })
    );
  });
});
