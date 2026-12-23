import React from 'react';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import Settings from '../../pages/Settings';

// Mock all dependencies
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: jest.fn(),
}));

jest.mock('../../contexts/AccountContext', () => ({
  useAccount: jest.fn(),
}));

jest.mock('../../contexts/BillingContext', () => ({
  useBilling: jest.fn(),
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
    t: (key) => {
      const translations = {
        'settings.title': 'Settings',
        'settings.signOut': 'Sign Out',
        'settings.accounts': 'Accounts',
        'settings.notifications': 'Notifications',
      };
      return translations[key] || key;
    },
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }) => children,
}));

jest.mock('../../theme/colors', () => ({
  getThemeColors: jest.fn(() => ({
    text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
    background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a', hover: '#2a2a2a' },
    border: { primary: '#333', secondary: '#222', muted: '#444' },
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

jest.mock('../../services/threadsApi', () => ({
  __esModule: true,
  default: {
    getAccounts: jest.fn(),
    disconnectAccount: jest.fn(),
    syncPosts: jest.fn(),
    startThreadsAuth: jest.fn(),
  },
}));

jest.mock('../../services/adminService', () => ({
  __esModule: true,
  default: {
    checkAdminStatus: jest.fn(),
  },
}));

jest.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    getBrandProfile: jest.fn(),
  },
}));

jest.mock('../../utils/errorHandler', () => ({
  sanitizeErrorMessage: jest.fn((msg) => msg),
  logError: jest.fn(),
  showErrorNotification: jest.fn(),
}));

import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useBilling } from '../../contexts/BillingContext';
import { useImpersonation } from '../../contexts/ImpersonationContext';
import { useCelebration } from '../../contexts/CelebrationContext';
import { useBrandSets } from '../../contexts/BrandSetContext';
import threadsApiService from '../../services/threadsApi';
import adminService from '../../services/adminService';
import apiService from '../../services/api';
import { getThemeColors, getChartColors } from '../../theme/colors';

const TestWrapper = ({ children }) => (
  <MantineProvider>
    <Notifications />
    <MemoryRouter>
      {children}
    </MemoryRouter>
  </MantineProvider>
);

describe('Settings', () => {
  const mockUser = {
    uid: 'test-user-123',
    email: 'test@example.com',
    displayName: 'Test User',
  };

  const mockAccount = {
    accountId: 'acc-123',
    handle: 'testhandle',
    username: 'Test User',
  };

  const mockThreadsAccounts = [
    {
      accountId: 'acc-123',
      handle: 'testhandle',
      username: 'Test User',
      threadsUserId: 'threads-123',
    },
    {
      accountId: 'acc-456',
      handle: 'anotherhandle',
      username: 'Another User',
      threadsUserId: 'threads-456',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    useAuth.mockReturnValue({
      currentUser: mockUser,
      logout: jest.fn(),
      linkedProviders: ['google.com'],
      linkEmailCredential: jest.fn(),
      linkGoogleAccount: jest.fn(),
      getTargetUserId: jest.fn().mockReturnValue(null),
    });

    useAccount.mockReturnValue({
      selectedAccountId: 'acc-123',
      selectedAccount: mockAccount,
      accounts: [mockAccount],
      loading: false,
      refreshAccounts: jest.fn(),
      selectAccount: jest.fn(),
      isAllAccounts: false,
    });

    useTheme.mockReturnValue({
      colorScheme: 'dark',
    });

    useBilling.mockReturnValue({
      subscriptionStatus: 'active',
      isPremium: false,
      loading: false,
    });

    useImpersonation.mockReturnValue({
      isImpersonating: false,
      originalUserId: null,
      impersonationState: null,
      startImpersonation: jest.fn(),
      stopImpersonation: jest.fn(),
      getTargetUserId: jest.fn().mockReturnValue(null),
    });

    threadsApiService.getAccounts.mockResolvedValue({
      accounts: mockThreadsAccounts,
      limits: { current: 2, max: 5, canAddMore: true },
    });

    adminService.checkAdminStatus.mockResolvedValue(false);
    apiService.getBrandProfile.mockResolvedValue(null);

    // Ensure theme colors mock is properly configured
    getThemeColors.mockReturnValue({
      text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
      background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a', hover: '#2a2a2a' },
      border: { primary: '#333', secondary: '#222', muted: '#444' },
      accent: { primary: '#6366f1', secondary: '#8b5cf6' },
      shadow: { sm: '0 1px 2px rgba(0,0,0,0.1)', md: '0 4px 6px rgba(0,0,0,0.1)', lg: '0 10px 15px rgba(0,0,0,0.1)' },
    });

    getChartColors.mockReturnValue({
      primary: '#6366f1',
      secondary: '#8b5cf6',
      tertiary: '#ec4899',
      quaternary: '#10b981',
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

  it('signs the user out', async () => {
    const mockLogout = jest.fn().mockResolvedValue();
    useAuth.mockReturnValue({
      currentUser: mockUser,
      logout: mockLogout,
      linkedProviders: ['google.com'],
      linkEmailCredential: jest.fn(),
      linkGoogleAccount: jest.fn(),
      getTargetUserId: jest.fn().mockReturnValue(null),
    });

    const user = userEvent.setup();

    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    await waitFor(() => {
      // Match either the translated text or the translation key
      expect(screen.getByRole('button', { name: /sign.?out|logout|signOut/i })).toBeInTheDocument();
    });

    const logoutButton = screen.getByRole('button', { name: /sign.?out|logout|signOut/i });
    await user.click(logoutButton);

    await waitFor(() => {
      expect(mockLogout).toHaveBeenCalled();
    });
  });

  it('should display connected Threads accounts on the channels tab', async () => {
    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));

    await waitFor(() => {
      expect(screen.getByText(/@testhandle/i)).toBeInTheDocument();
    });
  });

  it('marks accounts whose token stopped working as needing a reconnect', async () => {
    threadsApiService.getAccounts.mockResolvedValue({
      accounts: [{ ...mockThreadsAccounts[0], status: 'invalid' }, mockThreadsAccounts[1]],
      limits: { current: 2, max: 5, canAddMore: true },
    });

    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));

    expect(await screen.findAllByText('settings.channels.needsReconnect')).toHaveLength(1);
    expect(screen.getAllByText('settings.channels.active')).toHaveLength(1);
  });

  it('shows a single empty state when no channels are connected', async () => {
    threadsApiService.getAccounts.mockResolvedValue({
      accounts: [],
      limits: { current: 0, max: 1, canAddMore: true },
    });

    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));

    // The test t() mock returns keys, so assert on the i18n keys
    expect(await screen.findByText('settings.channels.empty')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'settings.channels.add' })).toHaveLength(1);
  });

  it('opens the channels tab when navigated with scrollToAccounts', async () => {
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={[{ pathname: '/app/settings', state: { scrollToAccounts: true } }]}>
          <Settings />
        </MemoryRouter>
      </MantineProvider>
    );

    expect(screen.getByRole('tab', { name: /channels/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('disconnects a Threads account only after the delete-data confirmation', async () => {
    threadsApiService.disconnectAccount.mockResolvedValue();

    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));
    await screen.findByText(/@testhandle/);

    fireEvent.click(screen.getAllByRole('button', { name: 'settings.threads.disconnectButton' })[0]);
    expect(await screen.findByText('Disconnect and delete data')).toBeInTheDocument();
    expect(threadsApiService.disconnectAccount).not.toHaveBeenCalled();

    // The server no longer returns the account after it's disconnected
    threadsApiService.getAccounts.mockResolvedValue({
      accounts: [mockThreadsAccounts[1]],
      limits: { current: 1, max: 5, canAddMore: true },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect and delete' }));

    await waitFor(() => expect(threadsApiService.disconnectAccount).toHaveBeenCalledWith('acc-123'));
    await waitFor(() => expect(screen.queryByText(/@testhandle/)).not.toBeInTheDocument());
  });

  it('loads the brand profile for the selected account and reloads it when the account changes', async () => {
    const { rerender } = render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(apiService.getBrandProfile).toHaveBeenCalledTimes(1);
    });

    // Change account
    useAccount.mockReturnValue({
      selectedAccountId: 'acc-456',
      selectedAccount: { accountId: 'acc-456', handle: 'newhandle' },
      accounts: [{ accountId: 'acc-456', handle: 'newhandle' }],
      loading: false,
      refreshAccounts: jest.fn(),
      selectAccount: jest.fn(),
      isAllAccounts: false,
    });

    rerender(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(apiService.getBrandProfile).toHaveBeenCalledWith(
        mockUser.uid,
        'acc-456'
      );
    });
  });

  it('does not show the non-functional auto-refresh toggle on the channels tab', async () => {
    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings/i, level: 1 })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));

    await waitFor(() => {
      expect(screen.getByText('settings.data.management.syncLabel')).toBeInTheDocument();
    });
    expect(screen.queryByText('settings.data.autoRefresh.label')).toBeNull();
  });

  it('offers a Reconnect button when a sync fails because the token expired', async () => {
    threadsApiService.syncPosts.mockRejectedValue(new Error('TOKEN_EXPIRED: re-authorization required'));
    threadsApiService.startThreadsAuth.mockResolvedValue({ authorizationUrl: null });

    render(
      <TestWrapper>
        <Settings />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings/i, level: 1 })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /channels/i }));
    fireEvent.click((await screen.findByText('settings.data.management.syncButton')).closest('button'));

    // The reconnect action lives inside the auth-required notification
    const notificationText = await screen.findByText('settings.messages.authRequired.message');
    const reconnectButton = within(notificationText.parentElement).getByRole('button', { name: /reconnect/i });
    fireEvent.click(reconnectButton);

    await waitFor(() => {
      expect(threadsApiService.startThreadsAuth).toHaveBeenCalled();
    });
  });
});
