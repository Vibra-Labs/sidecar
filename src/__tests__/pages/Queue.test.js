import React from 'react';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import Queue from '../../pages/Queue';
import { renderWithProviders } from '../utils/setupTestUtils';
import aiAnalysisService from '../../services/aiAnalysisService';
import { channelApiService } from '../../services/channelApi';
import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { useBilling } from '../../contexts/BillingContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useImpersonation } from '../../contexts/ImpersonationContext';
import { useCelebration } from '../../contexts/CelebrationContext';
import { useBrandSets } from '../../contexts/BrandSetContext';
import apiService from '../../services/api';
import { getThemeColors } from '../../theme/colors';

// Mock all context hooks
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
jest.mock('../../services/aiAnalysisService', () => ({
  __esModule: true,
  default: {
    getScheduledPosts: jest.fn(),
    deleteScheduledPost: jest.fn(),
    generateAIAnalysisWithContent: jest.fn(),
    publishNow: jest.fn(),
  },
}));

jest.mock('../../services/channelApi', () => ({
  __esModule: true,
  channelApiService: {
    getPostsPage: jest.fn(),
    syncPosts: jest.fn(),
  },
  CHANNEL_CONFIG: { threads: { name: 'Threads', maxLength: 500 } },
  CHANNEL_TYPES: { THREADS: 'threads', BLUESKY: 'bluesky', INSTAGRAM: 'instagram', FACEBOOK: 'facebook', MASTODON: 'mastodon' },
}));

jest.mock('../../services/progressTracking', () => ({
  __esModule: true,
  default: {
    createTask: jest.fn(),
  },
}));

jest.mock('../../services/threadsApi', () => ({
  __esModule: true,
  default: {
    getPosts: jest.fn(),
  },
}));

jest.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    schedulePost: jest.fn(),
    updatePostLocal: jest.fn(),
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
  })),
}));


describe('Queue', () => {
  const mockScheduledPosts = [
    {
      id: 'post-1',
      content: 'Test post 1',
      scheduledFor: new Date(Date.now() + 86400000).toISOString(), // Tomorrow
      status: 'scheduled',
    },
    {
      id: 'post-2',
      content: 'Test post 2',
      scheduledFor: new Date(Date.now() + 172800000).toISOString(), // In 2 days
      status: 'scheduled',
    },
  ];

  const renderQueue = (overrides = {}) => {
    // Setup default mock values for context hooks
    useAuth.mockReturnValue({
      currentUser: { uid: 'test-user-123', email: 'test@example.com' },
      user: { uid: 'test-user-123', email: 'test@example.com' },
      loading: false,
      ...overrides.authValue,
    });

    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: { accountId: 'acc-123', handle: 'testhandle' },
      accounts: [],
      loading: false,
      ...overrides.accountValue,
    });

    useBilling.mockReturnValue({
      isPremium: false,
      subscription: null,
      tier: 'free',
      loading: false,
      ...overrides.billingValue,
    });

    useTheme.mockReturnValue({
      colorScheme: 'dark',
      toggleColorScheme: jest.fn(),
      ...overrides.themeValue,
    });

    useImpersonation.mockReturnValue({
      isImpersonating: false,
      impersonationState: null,
      getTargetUserId: jest.fn().mockReturnValue(null),
      ...overrides.impersonationValue,
    });

    useBrandSets.mockReturnValue({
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
      ...overrides.brandSetValue,
    });

    return renderWithProviders(<Queue />, overrides);
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Reset all context mocks to default values
    useAuth.mockReturnValue({
      currentUser: { uid: 'test-user-123', email: 'test@example.com' },
      user: { uid: 'test-user-123', email: 'test@example.com' },
      loading: false,
    });

    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: { accountId: 'acc-123', handle: 'testhandle' },
      accounts: [],
      loading: false,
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

    // Ensure getThemeColors mock is properly configured
    getThemeColors.mockReturnValue({
      text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
      background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a' },
      border: { primary: '#333', secondary: '#555' },
      accent: { primary: '#6366f1', secondary: '#8b5cf6' },
      shadow: { sm: 'none', md: 'none', lg: 'none' },
    });

    // Ensure CelebrationContext mock is properly configured
    useCelebration.mockReturnValue({
      showCelebration: jest.fn(),
      hideCelebration: jest.fn(),
    });

    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: mockScheduledPosts,
    });
    channelApiService.getPostsPage.mockResolvedValue({ posts: [], nextCursor: null });
  });

  it('shows scheduled posts from the API in the list view', async () => {
    renderQueue();

    fireEvent.click(await screen.findByText('common.list'));

    expect(await screen.findByText('Test post 1')).toBeInTheDocument();
    expect(screen.getByText('Test post 2')).toBeInTheDocument();
    expect(aiAnalysisService.getScheduledPosts).toHaveBeenCalledWith('acc-123', null);
  });

  it('shows the load error with a working Retry', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    aiAnalysisService.getScheduledPosts
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValue({ posts: mockScheduledPosts });

    renderQueue();

    expect(await screen.findByText('Network down')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'queue.buttons.retry' }));

    await waitFor(() => expect(screen.queryByText('Network down')).not.toBeInTheDocument());
    expect(aiAnalysisService.getScheduledPosts).toHaveBeenCalledTimes(2);
  });

  it('deletes a scheduled post only after the user confirms', async () => {
    aiAnalysisService.deleteScheduledPost.mockResolvedValue({});
    renderQueue();
    fireEvent.click(await screen.findByText('common.list'));
    await screen.findByText('Test post 1');

    // Cancel: nothing is deleted
    fireEvent.click(screen.getAllByRole('button', { name: 'queue.buttons.delete' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete scheduled post?')).not.toBeInTheDocument());
    expect(aiAnalysisService.deleteScheduledPost).not.toHaveBeenCalled();
    expect(screen.getByText('Test post 1')).toBeInTheDocument();

    // Confirm: the post is deleted and removed from the list
    fireEvent.click(screen.getAllByRole('button', { name: 'queue.buttons.delete' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'deleteConfirm.confirm' }));

    await waitFor(() => expect(aiAnalysisService.deleteScheduledPost).toHaveBeenCalledWith('post-1'));
    await waitFor(() => expect(screen.queryByText('Test post 1')).not.toBeInTheDocument());
    expect(screen.getByText('Test post 2')).toBeInTheDocument();
  });

  it('free user at the queue cap gets an upgrade modal instead of a disabled button', async () => {
    const fivePosts = Array.from({ length: 5 }, (_, i) => ({
      id: `post-${i}`,
      content: `Post ${i}`,
      scheduledFor: new Date(Date.now() + (i + 1) * 86400000).toISOString(),
      status: 'scheduled',
    }));
    aiAnalysisService.getScheduledPosts.mockResolvedValue({ posts: fivePosts });

    renderQueue();

    const createButton = await screen.findByRole('button', { name: 'queue.buttons.createPost' });
    await waitFor(() => expect(createButton).not.toBeDisabled());
    fireEvent.click(createButton);

    expect(await screen.findByText(/your queue is full/i)).toBeInTheDocument();
  });

  it('history tab loads older posts page by page and dedupes them', async () => {
    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: { accountId: 'acc-123', handle: 'testhandle', channelType: 'threads' },
      accounts: [],
      loading: false,
    });
    channelApiService.getPostsPage
      .mockResolvedValueOnce({
        posts: [{ id: 'p1', text: 'Newest post', publishedAt: '2026-10-20T10:00:00Z' }],
        nextCursor: '2026-10-20T10:00:00Z',
      })
      .mockResolvedValueOnce({
        posts: [
          { id: 'p1', text: 'Newest post', publishedAt: '2026-10-20T10:00:00Z' },
          { id: 'p2', text: 'Older post', publishedAt: '2025-01-01T10:00:00Z' },
        ],
        nextCursor: null,
      });

    renderQueue();

    fireEvent.click(await screen.findByRole('tab', { name: /queue.tabs.published/ }));
    expect(await screen.findByText('Newest post')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'queue.history.loadOlder' }));

    expect(await screen.findByText('Older post')).toBeInTheDocument();
    expect(channelApiService.getPostsPage).toHaveBeenLastCalledWith('threads', 'acc-123', {
      limit: 50,
      before: '2026-10-20T10:00:00Z',
    });
    expect(screen.getAllByText('Newest post')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'queue.history.loadOlder' })).not.toBeInTheDocument();
    });
  });

  it('history tab with no stored posts syncs once from the platform, then shows them', async () => {
    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: { accountId: 'acc-123', handle: 'testhandle', channelType: 'threads' },
      accounts: [],
      loading: false,
    });
    channelApiService.getPostsPage
      .mockResolvedValueOnce({ posts: [], nextCursor: null })
      .mockResolvedValue({ posts: [{ id: 's1', text: 'Synced post', publishedAt: '2026-10-01T10:00:00Z' }], nextCursor: null });
    channelApiService.syncPosts.mockResolvedValue({});

    renderQueue();
    fireEvent.click(await screen.findByRole('tab', { name: /queue.tabs.published/ }));

    expect(await screen.findByText('Synced post')).toBeInTheDocument();
    expect(channelApiService.syncPosts).toHaveBeenCalledTimes(1);
    expect(channelApiService.syncPosts).toHaveBeenCalledWith('threads', 'acc-123', 90);
  });

  it('clicking a calendar post opens the side panel with its actions', async () => {
    const noonToday = new Date();
    noonToday.setHours(12, 0, 0, 0);
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [{ id: 'cal-1', content: 'Drop is live', channelType: 'threads', scheduledFor: noonToday.toISOString(), status: 'scheduled' }],
    });

    renderQueue();

    fireEvent.click(await screen.findByRole('button', { name: /Drop is live/ }));

    const panel = await screen.findByRole('region', { name: noonToday.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) });
    expect(panel).toHaveTextContent('Drop is live');
    expect(screen.getByRole('button', { name: 'queue.panel.edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'queue.panel.duplicate' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'queue.panel.reschedule' }));
    expect(await screen.findAllByText('Reschedule 1 Post')).not.toHaveLength(0);
  });

  it('network filter hides posts from a network', async () => {
    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: { accountId: 'acc-123', handle: 'testhandle', channelType: 'threads' },
      accounts: [{ accountId: 'acc-123', channelType: 'threads' }, { accountId: 'acc-456', channelType: 'bluesky' }],
      loading: false,
    });
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [
        { ...mockScheduledPosts[0], channelType: 'threads' },
        { ...mockScheduledPosts[1], channelType: 'bluesky' },
      ],
    });

    renderQueue();
    fireEvent.click(await screen.findByText('common.list'));
    expect(await screen.findByText('Test post 2')).toBeInTheDocument();

    const blueskyChip = screen.getByRole('button', { name: 'Bluesky' });
    expect(blueskyChip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(blueskyChip);

    expect(blueskyChip).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Test post 2')).not.toBeInTheDocument();
    expect(screen.getByText('Test post 1')).toBeInTheDocument();
  });

  it('bulk edit picks posts in the list and reschedules them together', async () => {
    renderQueue();
    fireEvent.click(await screen.findByText('common.list'));
    await screen.findByText('Test post 1');

    fireEvent.click(screen.getByRole('button', { name: 'queue.buttons.more' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'queue.buttons.bulkEdit' }));
    const reschedule = screen.getByRole('button', { name: 'queue.bulk.reschedule' });
    expect(reschedule).toBeDisabled();

    fireEvent.click(screen.getByText('Test post 1'));
    fireEvent.click(screen.getByText('Test post 2'));
    expect(reschedule).not.toBeDisabled();
    fireEvent.click(reschedule);

    expect(await screen.findAllByText('Reschedule 2 Posts')).not.toHaveLength(0);
  });

  it('overdue post in the list can be published now', async () => {
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [{
        id: 'late-1',
        content: 'Late post',
        accountId: 'acc-123',
        channelType: 'threads',
        scheduledFor: new Date(Date.now() - 3600000).toISOString(),
        status: 'scheduled',
      }],
    });
    aiAnalysisService.publishNow.mockResolvedValue({});
    aiAnalysisService.deleteScheduledPost.mockResolvedValue({});

    renderQueue();

    fireEvent.click(await screen.findByText('common.list'));
    fireEvent.click(await screen.findByRole('button', { name: 'queue.posts.publishNow' }));

    await waitFor(() => {
      expect(aiAnalysisService.publishNow).toHaveBeenCalledWith(expect.objectContaining({
        content: 'Late post',
        accountId: 'acc-123',
        channelType: 'threads',
      }));
    });
    await waitFor(() => {
      expect(aiAnalysisService.deleteScheduledPost).toHaveBeenCalledWith('late-1');
    });
  });

  it('keeps the header to Create post, with everything else under More', async () => {
    renderQueue();
    await screen.findByRole('button', { name: 'queue.buttons.createPost' });

    expect(screen.queryByRole('button', { name: 'queue.buttons.aiGenerate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'queue.buttons.importCsv' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'queue.buttons.more' }));
    expect(await screen.findByRole('menuitem', { name: 'queue.buttons.aiGenerate' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'queue.buttons.importCsv' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'common.refresh' })).toBeInTheDocument();
  });

  it('offers bulk creation options via the Create post split button menu', async () => {
    renderQueue();
    await screen.findByRole('button', { name: 'queue.buttons.createPost' });

    const moreCreateBtn = screen.getByRole('button', { name: 'queue.buttons.moreCreateOptions' });
    expect(moreCreateBtn).toBeInTheDocument();

    fireEvent.click(moreCreateBtn);
    expect(await screen.findByRole('menuitem', { name: 'queue.buttons.importCsv' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'queue.buttons.aiGenerate' })).toBeInTheDocument();
  });

  it('shows three tabs, with Evergreen and Media under More', async () => {
    renderQueue();
    await screen.findByRole('button', { name: 'queue.buttons.createPost' });

    expect(screen.queryByRole('tab', { name: /queue.tabs.evergreen/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'queue.tabs.more' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'queue.tabs.media' }));
    expect(screen.getByRole('button', { name: 'queue.tabs.more' })).toHaveTextContent('queue.tabs.media');
  });

  it('selected drafts show one Schedule button, with edit, export and delete under More', async () => {
    const drafts = [
      { id: 'd1', content: 'Draft one' },
      { id: 'd2', content: 'Draft two' },
    ];
    renderQueue({ initialEntries: [{ pathname: '/app/queue', state: { generatedContent: drafts, switchToGenerated: true } }] });
    expect(await screen.findByDisplayValue('Draft one')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('checkbox', { name: 'queue.generated.selectPost' })[0]);

    expect(screen.getByRole('button', { name: 'queue.generated.scheduleCount' })).toBeEnabled();
    expect(screen.queryByText('queue.generated.hint')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'queue.buttons.delete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'queue.buttons.edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'queue.buttons.export' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'queue.generated.more' }));
    expect(await screen.findByRole('menuitem', { name: 'queue.buttons.edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'queue.buttons.export' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'queue.buttons.delete' })).toBeInTheDocument();
  });

  it('schedule dialog shows days and times first, with the rest under More options', async () => {
    const drafts = [
      { id: 'd1', content: 'Draft one' },
      { id: 'd2', content: 'Draft two' },
    ];
    renderQueue({ initialEntries: [{ pathname: '/app/queue', state: { generatedContent: drafts, switchToGenerated: true } }] });
    await screen.findByDisplayValue('Draft one');
    screen.getAllByRole('checkbox', { name: 'queue.generated.selectPost' }).forEach((box) => fireEvent.click(box));
    fireEvent.click(screen.getByRole('button', { name: 'queue.generated.scheduleCount' }));

    await waitFor(() => expect(screen.getByText('queue.schedule.days')).toBeVisible());
    expect(screen.getByText('queue.schedule.perDay')).not.toBeVisible();
    expect(screen.getByLabelText('queue.schedule.skipBusyDays')).not.toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'queue.buttons.moreOptions' }));
    await waitFor(() => expect(screen.getByText('queue.schedule.perDay')).toBeVisible());
  });
  it('saves an edited draft once after typing stops', async () => {
    apiService.updatePostLocal.mockResolvedValue({ success: true });
    const drafts = [{ id: 'd1', content: 'Draft one' }];
    renderQueue({ initialEntries: [{ pathname: '/app/queue', state: { generatedContent: drafts, switchToGenerated: true } }] });
    const textarea = await screen.findByDisplayValue('Draft one');

    fireEvent.change(textarea, { target: { value: 'Draft one!' } });
    fireEvent.change(textarea, { target: { value: 'Draft one!!' } });

    await waitFor(() => expect(apiService.updatePostLocal).toHaveBeenCalled(), { timeout: 2000 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(apiService.updatePostLocal).toHaveBeenCalledTimes(1);
    expect(apiService.updatePostLocal).toHaveBeenCalledWith('d1', { content: 'Draft one!!' }, 'test-user-123', 'generatedPosts');
  });

  it('editing a second draft right away still saves the first one', async () => {
    apiService.updatePostLocal.mockResolvedValue({ success: true });
    const drafts = [{ id: 'd1', content: 'Draft one' }, { id: 'd2', content: 'Draft two' }];
    renderQueue({ initialEntries: [{ pathname: '/app/queue', state: { generatedContent: drafts, switchToGenerated: true } }] });

    fireEvent.change(await screen.findByDisplayValue('Draft one'), { target: { value: 'Draft one edited' } });
    fireEvent.change(screen.getByDisplayValue('Draft two'), { target: { value: 'Draft two edited' } });

    await waitFor(() => expect(apiService.updatePostLocal).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(apiService.updatePostLocal).toHaveBeenCalledWith('d1', { content: 'Draft one edited' }, 'test-user-123', 'generatedPosts');
    expect(apiService.updatePostLocal).toHaveBeenCalledWith('d2', { content: 'Draft two edited' }, 'test-user-123', 'generatedPosts');
  });
});
