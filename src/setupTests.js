import '@testing-library/jest-dom';

// Add polyfills BEFORE any imports that might need them
if (typeof global.TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

// Add missing globals for JSDOM
if (typeof global.crypto === 'undefined') {
  const { webcrypto } = require('crypto');
  global.crypto = webcrypto;
}

// Add ReadableStream polyfill for Firebase functions
if (typeof global.ReadableStream === 'undefined') {
  global.ReadableStream = class ReadableStream {
    constructor() { }
  };
}

// Add ResizeObserver polyfill
global.ResizeObserver = class ResizeObserver {
  observe() { }
  unobserve() { }
  disconnect() { }
};

// Mock matchMedia for Mantine
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(), // deprecated
    removeListener: jest.fn(), // deprecated
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

// Mock window.location for environment detection
delete window.location;
window.location = {
  hostname: 'localhost',
  href: 'http://localhost:3000',
  origin: 'http://localhost:3000',
  protocol: 'http:',
  host: 'localhost:3000',
  pathname: '/',
  search: '',
  hash: '',
  assign: jest.fn(),
  reload: jest.fn(),
  replace: jest.fn(),
};

// Mock window.history to avoid SecurityError with pushState
const originalPushState = window.history.pushState;
const originalReplaceState = window.history.replaceState;
window.history.pushState = jest.fn((state, title, url) => {
  // Only call original if URL is relative or same origin
  if (!url || url.startsWith('/') || url.startsWith(window.location.origin)) {
    try {
      originalPushState.call(window.history, state, title, url);
    } catch (e) {
      // Silently ignore in test environment
    }
  }
});
window.history.replaceState = jest.fn((state, title, url) => {
  if (!url || url.startsWith('/') || url.startsWith(window.location.origin)) {
    try {
      originalReplaceState.call(window.history, state, title, url);
    } catch (e) {
      // Silently ignore in test environment
    }
  }
});

// Mock Firebase Auth methods before modules are imported
jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(() => ({})),
  signInWithPopup: jest.fn(() => Promise.resolve({ user: null })),
  signInWithRedirect: jest.fn(() => Promise.resolve()),
  getRedirectResult: jest.fn(() => Promise.resolve(null)),
  signOut: jest.fn(() => Promise.resolve()),
  onAuthStateChanged: jest.fn((auth, callback) => {
    // Call callback with null user by default (no user logged in)
    if (callback) {
      setTimeout(() => callback(null), 0);
    }
    // Return unsubscribe function
    return jest.fn();
  }),
  setPersistence: jest.fn(() => Promise.resolve()),
  browserSessionPersistence: {},
  signInAnonymously: jest.fn(() => Promise.resolve({ user: {} })),
  GoogleAuthProvider: jest.fn(() => ({})),
  signInWithCredential: jest.fn(() => Promise.resolve({ user: {} })),
  createUserWithEmailAndPassword: jest.fn(() => Promise.resolve({ user: {} })),
  signInWithEmailAndPassword: jest.fn(() => Promise.resolve({ user: {} })),
  sendEmailVerification: jest.fn(() => Promise.resolve()),
  sendPasswordResetEmail: jest.fn(() => Promise.resolve()),
  linkWithCredential: jest.fn(() => Promise.resolve({ user: {} })),
  linkWithPopup: jest.fn(() => Promise.resolve({ user: {} })),
  EmailAuthProvider: {
    credential: jest.fn(() => ({})),
  },
  updateProfile: jest.fn(() => Promise.resolve()),
}));

// Mock Firebase Firestore
jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(() => ({})),
  collection: jest.fn(),
  doc: jest.fn(),
  getDocs: jest.fn(() => Promise.resolve({ docs: [], size: 0 })),
  getDoc: jest.fn(() => Promise.resolve({ exists: () => false })),
  addDoc: jest.fn(() => Promise.resolve({ id: 'mock-id' })),
  setDoc: jest.fn(() => Promise.resolve()),
  updateDoc: jest.fn(() => Promise.resolve()),
  deleteDoc: jest.fn(() => Promise.resolve()),
  query: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  onSnapshot: jest.fn(),
  serverTimestamp: jest.fn(() => 'mock-timestamp'),
  getCountFromServer: jest.fn(() => Promise.resolve({ data: () => ({ count: 0 }) })),
  increment: jest.fn((n) => ({ increment: n })),
}));

// Mock Firebase Functions
jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(() => ({})),
  httpsCallable: jest.fn(() => jest.fn(() => Promise.resolve({ data: {} }))),
}));

// Mock the main firebase module
jest.mock('./firebase', () => ({
  auth: {
    currentUser: null,
  },
  db: {},
  functions: {},
  googleProvider: {},
}));

// Mock analytics service to prevent real GA calls during tests
jest.mock('./services/analyticsService', () => ({
  __esModule: true,
  default: {
    isAvailable: jest.fn(() => true),
    setConsent: jest.fn(),
    setUserId: jest.fn(),
    initializeAnonymousTracking: jest.fn(),
    trackPageView: jest.fn(),
    trackLogin: jest.fn(),
    trackLogout: jest.fn(),
    trackLandingEvent: jest.fn(),
    trackInteraction: jest.fn(),
    trackFeatureUsage: jest.fn(),
    trackError: jest.fn(),
    trackFunnelStep: jest.fn(),
    trackFunnelSignup: jest.fn(),
    trackAIAnalysis: jest.fn(),
    trackContentGeneration: jest.fn(),
    trackSubscription: jest.fn(),
    trackEngagement: jest.fn(),
    trackClarityTag: jest.fn(),
    trackPostSync: jest.fn(),
    trackAccountConnection: jest.fn(),
    trackAccountConnected: jest.fn(),
    trackScheduledPostPublish: jest.fn(),
    trackBulkOperation: jest.fn(),
    trackQueueOperation: jest.fn(),
    trackAIContentGeneration: jest.fn(),
    trackBrandProfileSetup: jest.fn(),
    trackDataExport: jest.fn(),
    trackUpgradePrompt: jest.fn(),
    trackVariantCTAClick: jest.fn(),
    trackButtonClick: jest.fn(),
    trackEvent: jest.fn(),
    trackGoogleAdsSignup: jest.fn(),
    trackGoogleAdsPurchase: jest.fn(),
    trackBeginCheckout: jest.fn(),
    trackUpgradePageView: jest.fn(),
    trackCheckoutCancelled: jest.fn(),
    trackPaywallHit: jest.fn(),
    trackFirstPostCreated: jest.fn(),
    trackSignupStarted: jest.fn(),
  },
}));

// Mock all context providers globally to avoid provider nesting issues
// Import mock user first
import { mockUser } from './__tests__/utils/setupTestUtils';

// Mock AuthContext
// AuthContext mock removed to allow real context usage with MockAuthProvider

// Mock AccountContext
jest.mock('./contexts/AccountContext', () => {
  const React = require('react');
  const actual = jest.requireActual('./contexts/AccountContext');

  return {
    ...actual,
    useAccount: jest.fn(() => ({
      accounts: [],
      selectedAccountId: null,
      selectedAccount: null,
      primaryAccount: null,
      limits: { current: 0, max: 5, canAddMore: true },
      loading: false,
      selectAccount: jest.fn(),
      refreshAccounts: jest.fn().mockResolvedValue(),
      loadAccounts: jest.fn().mockResolvedValue(),
    })),
    AccountProvider: ({ children }) => children,
  };
});

// Mock ImpersonationContext
jest.mock('./contexts/ImpersonationContext', () => {
  const React = require('react');
  const actual = jest.requireActual('./contexts/ImpersonationContext');

  return {
    ...actual,
    useImpersonation: jest.fn(() => ({
      impersonationState: null,
      isImpersonating: false,
      loading: false,
      startImpersonation: jest.fn().mockResolvedValue(),
      endImpersonation: jest.fn().mockResolvedValue(),
      getTargetUserId: jest.fn().mockReturnValue(null),
      getTargetUserInfo: jest.fn().mockReturnValue(null),
    })),
    ImpersonationProvider: ({ children }) => children,
  };
});

// Mock BillingContext
jest.mock('./contexts/BillingContext', () => {
  const React = require('react');
  const actual = jest.requireActual('./contexts/BillingContext');

  return {
    ...actual,
    useBilling: jest.fn(() => ({
      isPremium: false,
      subscription: null,
      tier: 'free',
      loading: false,
      checkSubscription: jest.fn().mockResolvedValue(),
    })),
    BillingProvider: ({ children }) => children,
  };
});

// Mock BrandSetContext
jest.mock('./contexts/BrandSetContext', () => ({
  useBrandSets: jest.fn(() => ({
    brandSets: [],
    selectedSetId: null,
    selectedSet: null,
    loading: false,
    error: null,
    canCreateMore: true,
    isAdmin: false,
    selectBrandSet: jest.fn(),
    createBrandSet: jest.fn().mockResolvedValue({ brandSet: { id: 'new-set' } }),
    updateBrandSet: jest.fn().mockResolvedValue(),
    deleteBrandSet: jest.fn().mockResolvedValue(),
    loadBrandSets: jest.fn().mockResolvedValue(),
  })),
  BrandSetProvider: ({ children }) => children,
}));

// Mock ThemeContext
jest.mock('./contexts/ThemeContext', () => {
  const React = require('react');
  const actual = jest.requireActual('./contexts/ThemeContext');

  return {
    ...actual,
    useTheme: jest.fn(() => ({
      colorScheme: 'dark',
      toggleColorScheme: jest.fn(),
    })),
    ThemeProvider: ({ children }) => children,
  };
});

// Mock @react-oauth/google
jest.mock('@react-oauth/google', () => {
  const React = require('react');
  return {
    GoogleOAuthProvider: ({ children }) => children,
    GoogleLogin: ({ onSuccess, onError, text }) =>
      React.createElement('button', {
        onClick: () => onSuccess({ credential: 'mock-credential' })
      }, text === 'continue_with' ? 'Continue with Google' : 'Sign in with Google'),
    useGoogleLogin: () => ({
      login: jest.fn(),
    }),
  };
});

// Mock theme colors
jest.mock('./theme/colors', () => ({
  getThemeColors: jest.fn(() => ({
    text: { primary: '#fff', secondary: '#aaa', tertiary: '#888', muted: '#666' },
    background: { primary: '#000', secondary: '#111', card: '#1a1a1a', modal: '#1a1a1a', hover: '#2a2a2a' },
    border: { primary: '#333', secondary: '#222', muted: '#444' },
    accent: { primary: '#6366f1', secondary: '#8b5cf6' },
    primary: '#6d28d9',
    shadow: { sm: '0 1px 2px rgba(0,0,0,0.1)', md: '0 4px 6px rgba(0,0,0,0.1)', lg: '0 10px 15px rgba(0,0,0,0.1)' },
  })),
  getChartColors: jest.fn(() => ({
    primary: '#6366f1',
    secondary: '#8b5cf6',
    tertiary: '#ec4899',
    quaternary: '#10b981',
  })),
  colors: {
    primary: { 50: '#f3e8ff', 100: '#e9d5ff', 200: '#d8b4fe', 300: '#c084fc', 400: '#a855f7', 500: '#9333ea', 600: '#6d28d9', 700: '#5b21b6', 800: '#4c1d95', 900: '#3b0764' },
    brand: { 50: '#f8f4ff', 100: '#e9d8fd', 200: '#d6bcfa', 300: '#b794f6', 400: '#9f7aea', 500: '#805ad5', 600: '#6b46c1', 700: '#553c9a', 800: '#44337a', 900: '#322659' },
    gray: { 50: '#f8f9fa', 100: '#e9ecef', 200: '#dee2e6', 300: '#ced4da', 400: '#adb5bd', 500: '#6c757d', 600: '#495057', 700: '#343a40', 800: '#212529', 900: '#0d1117' },
    success: { 50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399', 500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b' },
    error: { 50: '#fef2f2', 100: '#fee2e2', 200: '#fecaca', 300: '#fca5a5', 400: '#f87171', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b', 900: '#7f1d1d' },
    info: { 50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 300: '#93c5fd', 400: '#60a5fa', 500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a' },
    warning: { 50: '#fff7ed', 100: '#ffedd5', 200: '#fed7aa', 300: '#fdba74', 400: '#fb923c', 500: '#f97316', 600: '#ea580c', 700: '#c2410c', 800: '#9a3412', 900: '#7c2d12' },
  },
}));

// Mock react-i18next
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) => key,
    i18n: {
      language: 'en',
      changeLanguage: jest.fn().mockResolvedValue(),
    },
  }),
  Trans: ({ children }) => children,
  initReactI18next: {
    type: '3rdParty',
    init: jest.fn(),
  },
}));

// Mock CelebrationContext
jest.mock('./contexts/CelebrationContext', () => {
  const React = require('react');
  return {
    useCelebration: jest.fn(() => ({
      showCelebration: jest.fn(),
      hideCelebration: jest.fn(),
    })),
    CelebrationProvider: ({ children }) => children,
  };
});

// Mock LanguageContext
jest.mock('./contexts/LanguageContext', () => {
  const React = require('react');
  return {
    useLanguage: jest.fn(() => ({
      currentLanguage: 'en',
      changeLanguage: jest.fn().mockResolvedValue(),
      t: (key) => key,
      availableLanguages: [
        { code: 'en', name: 'English', nativeName: 'English' },
        { code: 'es', name: 'Spanish', nativeName: 'Español' },
      ],
    })),
    LanguageProvider: ({ children }) => children,
  };
});

// Setup custom test environment
import { setupTestEnvironment } from './__tests__/utils/setupTestUtils';
setupTestEnvironment();
