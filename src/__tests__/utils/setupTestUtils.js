// Comprehensive test utilities for consistent testing across the application
// This file provides all required providers and mocks for React Testing Library tests
import React from 'react';
import { render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { MemoryRouter } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { HelmetProvider } from 'react-helmet-async';
import { AuthContext } from '../../contexts/AuthContext';

// ============================================================================
// MOCK GLOBAL APIS
// ============================================================================

// Mock Firebase
export const mockFirebaseAuth = {
  currentUser: null,
  onAuthStateChanged: jest.fn(),
  signInWithPopup: jest.fn(),
  signInWithRedirect: jest.fn(),
  getRedirectResult: jest.fn(),
  signOut: jest.fn(),
  setPersistence: jest.fn(),
  signInAnonymously: jest.fn(),
};

export const mockFirestore = {
  collection: jest.fn(),
  doc: jest.fn(),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  addDoc: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  deleteDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
};

// Mock Google Analytics
export const mockGtag = jest.fn();
global.gtag = mockGtag;

// Mock IntersectionObserver for framer-motion and other libraries
global.IntersectionObserver = class IntersectionObserver {
  constructor() { }
  disconnect() { }
  observe() { }
  takeRecords() {
    return [];
  }
  unobserve() { }
};

// Mock window properties
Object.defineProperty(window, 'location', {
  value: {
    href: 'http://localhost:3000',
    pathname: '/',
    origin: 'http://localhost:3000',
    assign: jest.fn(),
  },
  writable: true,
});

Object.defineProperty(window, 'sessionStorage', {
  value: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
    clear: jest.fn(),
  },
  writable: true,
});

Object.defineProperty(window, 'localStorage', {
  value: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
    clear: jest.fn(),
  },
  writable: true,
});

// Force mock matchMedia to ensure it works for Mantine
const matchMediaMock = jest.fn().mockImplementation(query => {
  return {
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(), // deprecated
    removeListener: jest.fn(), // deprecated
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  };
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: matchMediaMock,
});

// Also set on global just in case
global.matchMedia = matchMediaMock;

// ============================================================================
// MOCK DATA
// ============================================================================

export const mockUser = {
  uid: 'test-user-123',
  email: 'test@example.com',
  displayName: 'Test User',
  photoURL: 'https://example.com/photo.jpg',
  isAnonymous: false,
  metadata: {
    creationTime: '2024-01-01T00:00:00.000Z',
    lastSignInTime: '2024-01-01T00:00:00.000Z',
  },
};

export const mockAnonymousUser = {
  uid: 'anonymous-123',
  email: null,
  displayName: null,
  photoURL: null,
  isAnonymous: true,
  metadata: {
    creationTime: '2024-01-01T00:00:00.000Z',
    lastSignInTime: '2024-01-01T00:00:00.000Z',
  },
};

export const mockAccount = {
  accountId: 'acc-123',
  handle: 'testhandle',
  username: 'Test User',
  isPrimary: true,
  profilePictureUrl: 'https://example.com/profile.jpg',
  followers: 1000,
  following: 500,
};

export const mockAccounts = [
  mockAccount,
  {
    accountId: 'acc-456',
    handle: 'secondhandle',
    username: 'Second Account',
    isPrimary: false,
    profilePictureUrl: 'https://example.com/profile2.jpg',
    followers: 500,
    following: 250,
  },
];

export const mockBillingInfo = {
  isPremium: false,
  subscription: null,
  tier: 'free',
};

export const mockPremiumBillingInfo = {
  isPremium: true,
  subscription: {
    status: 'active',
    tier: 'premium',
    expiresAt: '2024-12-31T23:59:59.000Z',
  },
  tier: 'premium',
};

// ============================================================================
// CONTEXT PROVIDERS
// ============================================================================

// Mock AuthContext
// AuthContext is imported from ../../contexts/AuthContext

export const MockAuthProvider = ({
  children,
  value = {},
}) => {
  const defaultValue = {
    currentUser: mockUser,
    user: mockUser,
    signInWithGoogle: jest.fn().mockResolvedValue(mockUser),
    signInWithGoogleCredential: jest.fn().mockResolvedValue(mockUser),
    logout: jest.fn().mockResolvedValue(),
    loading: false,
    error: null,
    ...value,
  };

  return (
    <AuthContext.Provider value={defaultValue}>
      {children}
    </AuthContext.Provider>
  );
};

// Mock AccountContext
const AccountContext = React.createContext(null);

export const MockAccountProvider = ({
  children,
  value = {},
}) => {
  const defaultValue = {
    accounts: mockAccounts,
    selectedAccountId: mockAccount.accountId,
    selectedAccount: mockAccount,
    primaryAccount: mockAccount,
    limits: { current: 1, max: 5, canAddMore: true },
    loading: false,
    selectAccount: jest.fn(),
    refreshAccounts: jest.fn().mockResolvedValue(),
    loadAccounts: jest.fn().mockResolvedValue(),
    ...value,
  };

  return (
    <AccountContext.Provider value={defaultValue}>
      {children}
    </AccountContext.Provider>
  );
};

// Mock ImpersonationContext
const ImpersonationContext = React.createContext(null);

export const MockImpersonationProvider = ({
  children,
  value = {},
}) => {
  const defaultValue = {
    impersonationState: null,
    isImpersonating: false,
    loading: false,
    startImpersonation: jest.fn().mockResolvedValue(),
    endImpersonation: jest.fn().mockResolvedValue(),
    getTargetUserId: jest.fn().mockReturnValue(null),
    getTargetUserInfo: jest.fn().mockReturnValue(null),
    ...value,
  };

  return (
    <ImpersonationContext.Provider value={defaultValue}>
      {children}
    </ImpersonationContext.Provider>
  );
};

// Mock BillingContext
const BillingContext = React.createContext(null);

export const MockBillingProvider = ({
  children,
  value = {},
}) => {
  const defaultValue = {
    isPremium: false,
    subscription: null,
    tier: 'free',
    loading: false,
    checkSubscription: jest.fn().mockResolvedValue(),
    ...value,
  };

  return (
    <BillingContext.Provider value={defaultValue}>
      {children}
    </BillingContext.Provider>
  );
};

// Mock ThemeContext
const ThemeContext = React.createContext(null);

export const MockThemeProvider = ({
  children,
  value = {},
}) => {
  const defaultValue = {
    colorScheme: 'dark',
    toggleColorScheme: jest.fn(),
    ...value,
  };

  return (
    <ThemeContext.Provider value={defaultValue}>
      {children}
    </ThemeContext.Provider>
  );
};

// ============================================================================
// COMPREHENSIVE TEST WRAPPER
// ============================================================================

/**
 * Comprehensive test wrapper that includes ALL providers needed by the application
 * @param {Object} options - Configuration options
 * @param {Array} options.initialEntries - Router initial entries (default: ['/'])
 * @param {Object} options.authValue - Custom AuthContext value
 * @param {Object} options.accountValue - Custom AccountContext value
 * @param {Object} options.impersonationValue - Custom ImpersonationContext value
 * @param {Object} options.billingValue - Custom BillingContext value
 * @param {Object} options.themeValue - Custom ThemeContext value
 * @returns {Object} - React Testing Library render result
 */
export const TestWrapper = ({
  children,
  initialEntries = ['/'],
  authValue = {},
  accountValue = {},
  impersonationValue = {},
  billingValue = {},
  themeValue = {},
}) => {
  const googleClientId = 'test-google-client-id';

  return (
    <HelmetProvider>
      <GoogleOAuthProvider clientId={googleClientId}>
        <MockThemeProvider value={themeValue}>
          <MockAuthProvider value={authValue}>
            <MockImpersonationProvider value={impersonationValue}>
              <MockBillingProvider value={billingValue}>
                <MockAccountProvider value={accountValue}>
                  <MantineProvider>
                    <Notifications />
                    <MemoryRouter initialEntries={initialEntries}>
                      {children}
                    </MemoryRouter>
                  </MantineProvider>
                </MockAccountProvider>
              </MockBillingProvider>
            </MockImpersonationProvider>
          </MockAuthProvider>
        </MockThemeProvider>
      </GoogleOAuthProvider>
    </HelmetProvider>
  );
};

/**
 * Render a component with all required providers
 * @param {React.Element} component - Component to render
 * @param {Object} options - Configuration options (same as TestWrapper)
 * @returns {Object} - React Testing Library render result
 */
export const renderWithProviders = (component, options = {}) => {
  const {
    initialEntries = ['/'],
    authValue = {},
    accountValue = {},
    impersonationValue = {},
    billingValue = {},
    themeValue = {},
    ...renderOptions
  } = options;

  const Wrapper = ({ children }) => (
    <TestWrapper
      initialEntries={initialEntries}
      authValue={authValue}
      accountValue={accountValue}
      impersonationValue={impersonationValue}
      billingValue={billingValue}
      themeValue={themeValue}
    >
      {children}
    </TestWrapper>
  );

  return render(component, { wrapper: Wrapper, ...renderOptions });
};

// ============================================================================
// HELPER FUNCTIONS TO OVERRIDE GLOBAL MOCKS
// ============================================================================

/**
 * Set mock values for context hooks (works with global mocks in setupTests.js)
 */
export const setMockContexts = ({
  auth = null,
  account = null,
  impersonation = null,
  billing = null,
  theme = null,
} = {}) => {
  // Dynamically import mocked contexts and update their return values
  if (auth !== null) {
    const { useAuth } = require('../../contexts/AuthContext');
    useAuth.mockReturnValue({
      currentUser: mockUser,
      user: mockUser,
      signInWithGoogle: jest.fn().mockResolvedValue(mockUser),
      signInWithGoogleCredential: jest.fn().mockResolvedValue(mockUser),
      logout: jest.fn().mockResolvedValue(),
      loading: false,
      error: null,
      ...auth,
    });
  }

  if (account !== null) {
    const { useAccount } = require('../../contexts/AccountContext');
    useAccount.mockReturnValue({
      accounts: mockAccounts,
      selectedAccountId: mockAccount.accountId,
      selectedAccount: mockAccount,
      primaryAccount: mockAccount,
      limits: { current: 1, max: 5, canAddMore: true },
      loading: false,
      selectAccount: jest.fn(),
      refreshAccounts: jest.fn().mockResolvedValue(),
      loadAccounts: jest.fn().mockResolvedValue(),
      ...account,
    });
  }

  if (impersonation !== null) {
    const { useImpersonation } = require('../../contexts/ImpersonationContext');
    useImpersonation.mockReturnValue({
      impersonationState: null,
      isImpersonating: false,
      loading: false,
      startImpersonation: jest.fn().mockResolvedValue(),
      endImpersonation: jest.fn().mockResolvedValue(),
      getTargetUserId: jest.fn().mockReturnValue(null),
      getTargetUserInfo: jest.fn().mockReturnValue(null),
      ...impersonation,
    });
  }

  if (billing !== null) {
    const { useBilling } = require('../../contexts/BillingContext');
    useBilling.mockReturnValue({
      isPremium: false,
      subscription: null,
      tier: 'free',
      loading: false,
      checkSubscription: jest.fn().mockResolvedValue(),
      ...billing,
    });
  }

  if (theme !== null) {
    const { useTheme } = require('../../contexts/ThemeContext');
    useTheme.mockReturnValue({
      colorScheme: 'dark',
      toggleColorScheme: jest.fn(),
      ...theme,
    });
  }
};

// ============================================================================
// CONVENIENCE FUNCTIONS FOR COMMON SCENARIOS
// ============================================================================

/**
 * Render with authenticated user
 */
export const renderWithAuth = (component, options = {}) => {
  setMockContexts({
    auth: {
      currentUser: mockUser,
      user: mockUser,
      loading: false,
    },
  });

  return renderWithProviders(component, options);
};

/**
 * Render with unauthenticated state
 */
export const renderWithoutAuth = (component, options = {}) => {
  return renderWithProviders(component, {
    authValue: {
      currentUser: null,
      user: null,
      loading: false,
    },
    ...options,
  });
};

/**
 * Render with premium user
 */
export const renderWithPremium = (component, options = {}) => {
  return renderWithProviders(component, {
    authValue: {
      currentUser: mockUser,
      user: mockUser,
      loading: false,
    },
    billingValue: mockPremiumBillingInfo,
    ...options,
  });
};

/**
 * Render with loading auth state
 */
export const renderWithAuthLoading = (component, options = {}) => {
  return renderWithProviders(component, {
    authValue: {
      currentUser: null,
      user: null,
      loading: true,
    },
    ...options,
  });
};

/**
 * Render with selected account
 */
export const renderWithAccount = (component, account = mockAccount, options = {}) => {
  return renderWithProviders(component, {
    accountValue: {
      selectedAccount: account,
      selectedAccountId: account.accountId,
      accounts: [account],
    },
    ...options,
  });
};

/**
 * Render with impersonation active
 */
export const renderWithImpersonation = (component, targetUser = {}, options = {}) => {
  return renderWithProviders(component, {
    impersonationValue: {
      isImpersonating: true,
      impersonationState: {
        targetUserId: targetUser.uid || 'target-user-123',
        targetEmail: targetUser.email || 'target@example.com',
        targetDisplayName: targetUser.displayName || 'Target User',
      },
      getTargetUserId: jest.fn().mockReturnValue(targetUser.uid || 'target-user-123'),
      getTargetUserInfo: jest.fn().mockReturnValue({
        userId: targetUser.uid || 'target-user-123',
        email: targetUser.email || 'target@example.com',
        displayName: targetUser.displayName || 'Target User',
      }),
    },
    ...options,
  });
};

// ============================================================================
// WAIT UTILITIES
// ============================================================================

export const waitForLoadingToFinish = async (getByText) => {
  const { waitForElementToBeRemoved } = await import('@testing-library/react');
  try {
    await waitForElementToBeRemoved(() => getByText(/loading/i), { timeout: 3000 });
  } catch {
    // Loading element might not exist or might already be gone
  }
};

// ============================================================================
// MOCK API RESPONSES
// ============================================================================

export const mockApiResponses = {
  threads: {
    getAccounts: jest.fn().mockResolvedValue({
      accounts: mockAccounts,
      limits: { current: 2, max: 5, canAddMore: true },
    }),
    getUserPosts: jest.fn().mockResolvedValue([
      {
        id: 'post1',
        text: 'Test post content',
        timestamp: '2024-01-01T12:00:00.000Z',
        likes: 10,
        replies: 5,
        reposts: 2,
        views: 100,
      }
    ]),
    syncPosts: jest.fn().mockResolvedValue({ success: true }),
  },
  analytics: {
    generateAIAnalysisWithContent: jest.fn().mockResolvedValue({
      analysis: 'Test analysis',
      generatedContent: [
        {
          id: 'gen1',
          content: 'Generated post 1',
          reasoning: 'Based on trending topics',
          confidence: 85,
        }
      ]
    }),
    getScheduledPosts: jest.fn().mockResolvedValue({
      posts: [
        {
          id: 'sched1',
          content: 'Scheduled post',
          scheduledFor: '2024-01-02T10:00:00.000Z',
          status: 'scheduled',
        }
      ]
    }),
  },
  billing: {
    getSubscriptionStatus: jest.fn().mockResolvedValue({
      isActive: true,
      tier: 'premium',
      expiresAt: '2024-12-31T23:59:59.000Z',
    }),
  },
  api: {
    getUsageLimits: jest.fn().mockResolvedValue({
      scrapes: { used: 5, limit: 10 },
      generations: { used: 3, limit: 5 },
    }),
    getAllScrapedPosts: jest.fn().mockResolvedValue([]),
    getAllGeneratedPosts: jest.fn().mockResolvedValue([]),
    schedulePost: jest.fn().mockResolvedValue({ success: true }),
  },
};

// ============================================================================
// RESET FUNCTIONS
// ============================================================================

/**
 * Reset all mocks to their initial state
 */
export const resetAllMocks = () => {
  jest.clearAllMocks();
  mockGtag.mockClear();
  mockFirebaseAuth.onAuthStateChanged.mockClear();
  mockFirebaseAuth.signInWithPopup.mockClear();
  mockFirebaseAuth.signOut.mockClear();

  // Reset window mocks
  window.sessionStorage.getItem.mockClear();
  window.sessionStorage.setItem.mockClear();
  window.sessionStorage.removeItem.mockClear();
  window.localStorage.getItem.mockClear();
  window.localStorage.setItem.mockClear();
  window.localStorage.removeItem.mockClear();

  // Reset API mocks
  Object.values(mockApiResponses).forEach(service => {
    Object.values(service).forEach(method => {
      if (typeof method.mockClear === 'function') {
        method.mockClear();
      }
    });
  });

  // Restore matchMedia implementation (react-scripts resets mocks by default)
  if (window.matchMedia && jest.isMockFunction(window.matchMedia)) {
    window.matchMedia.mockImplementation(query => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
  }
};

// ============================================================================
// CUSTOM MATCHERS
// ============================================================================

export const customMatchers = {
  toHaveBeenCalledWithAnalyticsEvent: (received, eventType, eventCategory) => {
    const calls = received.mock.calls;
    const matchingCall = calls.find(call =>
      call[0] === 'event' &&
      call[1] === eventType &&
      call[2]?.event_category === eventCategory
    );

    return {
      pass: !!matchingCall,
      message: () =>
        `Expected gtag to have been called with event "${eventType}" and category "${eventCategory}"`,
    };
  },
};

// ============================================================================
// SETUP FUNCTION
// ============================================================================

/**
 * Setup function to be called in setupTests.js
 */
export const setupTestEnvironment = () => {
  // Add custom matchers
  expect.extend(customMatchers);

  // Global test setup
  beforeEach(() => {
    resetAllMocks();

    // Restore matchMedia implementation (react-scripts resets mocks by default)
    if (window.matchMedia && jest.isMockFunction(window.matchMedia)) {
      window.matchMedia.mockImplementation(query => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }));
    }
  });
};
