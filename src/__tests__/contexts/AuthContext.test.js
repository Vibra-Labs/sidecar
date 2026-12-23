import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../../contexts/AuthContext';


const mockUser = {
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

const mockAnonymousUser = {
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

import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  signInAnonymously
} from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';

// Mock analytics service with all required methods
jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: {
    setUserId: jest.fn(),
    trackFunnelSignup: jest.fn(),
    trackLogin: jest.fn(),
    trackLogout: jest.fn(),
    trackPageView: jest.fn(),
    trackError: jest.fn(),
    trackFeatureUsage: jest.fn(),
    trackInteraction: jest.fn(),
    trackLandingEvent: jest.fn(),
    setConsent: jest.fn(),
    trackClarityTag: jest.fn(),
  },
}));

// Import the mocked analytics service to get reference to the mocked function
import analyticsService from '../../services/analyticsService';
const mockSetUserId = analyticsService.setUserId;

// Test component that uses the auth context
const TestComponent = () => {
  const { currentUser, loading, error, signInWithGoogle, logout, emailVerified } = useAuth();

  return (
    <div>
      <div data-testid="loading">{loading.toString()}</div>
      <div data-testid="user">{currentUser?.email || 'null'}</div>
      <div data-testid="error">{error || 'null'}</div>
      <div data-testid="verified">{String(emailVerified)}</div>
      <button onClick={signInWithGoogle} data-testid="signin">Sign In</button>
      <button onClick={() => logout().catch(() => { })} data-testid="logout">Logout</button>
    </div>
  );
};

describe('AuthContext', () => {
  let unsubscribeMock;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock unsubscribe function
    unsubscribeMock = jest.fn();

    // Mock onAuthStateChanged to properly call the callback and return unsubscribe
    onAuthStateChanged.mockImplementation((auth, callback) => {
      // Call the callback immediately with null user to simulate initial state
      setTimeout(() => callback(null), 0);
      return unsubscribeMock;
    });

    // Mock Firestore responses
    doc.mockReturnValue({ id: 'test-doc-id' });
    getDoc.mockResolvedValue({
      exists: () => false,
    });
    setDoc.mockResolvedValue();

    // Mock redirect result
    getRedirectResult.mockResolvedValue(null);

    // Mock other auth methods
    signInWithPopup.mockResolvedValue({ user: mockUser });
    signOut.mockResolvedValue();
    signInAnonymously.mockResolvedValue({ user: mockAnonymousUser });

    // Clear session storage
    Object.defineProperty(window, 'sessionStorage', {
      value: {
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
      },
      writable: true,
    });

    // Mock window.location.assign
    delete window.location;
    window.location = {
      assign: jest.fn(),
      pathname: '/',
      hostname: 'localhost'
    };
  });

  test('should update state when user is authenticated', async () => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Simulate user authentication
    await act(async () => {
      authStateCallback(mockUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
      expect(screen.getByTestId('user')).toHaveTextContent(mockUser.email);
    });

    // Should set analytics user ID
    expect(mockSetUserId).toHaveBeenCalledWith(mockUser.uid);
  });

  test('restoring a session does not count as a login or a signup funnel step', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ visitCount: 3 }) });
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback(mockUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(analyticsService.trackLogin).not.toHaveBeenCalled();
    expect(analyticsService.trackFunnelSignup).not.toHaveBeenCalled();
  });

  test.each([
    ['Google user with unverified flag', [{ providerId: 'google.com' }], false, 'true'],
    ['email/password user not yet verified', [{ providerId: 'password' }], false, 'false'],
    ['email/password user who verified', [{ providerId: 'password' }], true, 'true'],
  ])('emailVerified: %s', async (_label, providerData, emailVerified, expected) => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback({ ...mockUser, providerData, emailVerified });
    });

    await waitFor(() => {
      expect(screen.getByTestId('verified')).toHaveTextContent(expected);
    });
  });

  test('should handle anonymous user authentication', async () => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback(mockAnonymousUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });

    // Should not set analytics user ID for anonymous users
    expect(mockSetUserId).not.toHaveBeenCalled();
  });

  test('should create user profile for new users', async () => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    getDoc.mockResolvedValue({
      exists: () => false,
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback(mockUser);
    });

    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          email: mockUser.email,
          displayName: mockUser.displayName,
          photoURL: mockUser.photoURL,
          createdAt: expect.any(Date),
          lastLoginAt: expect.any(Date),
        })
      );
    });
  });

  test('should update existing user profile', async () => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ visitCount: 5 }),
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback(mockUser);
    });

    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          email: mockUser.email,
          displayName: mockUser.displayName,
          photoURL: mockUser.photoURL,
          lastLoginAt: expect.any(Date),
          visitCount: 6,
        }),
        { merge: true }
      );
    });
  });

  test('should handle Google sign in with popup on desktop', async () => {
    // Mock desktop user agent
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      configurable: true,
    });

    Object.defineProperty(window, 'innerWidth', {
      value: 1200,
      configurable: true,
    });

    signInWithPopup.mockResolvedValue({ user: mockUser });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    await act(async () => {
      screen.getByTestId('signin').click();
    });

    expect(signInWithPopup).toHaveBeenCalled();
  });

  test('should handle mobile sign in with redirect', async () => {
    // Mock mobile user agent
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)',
      configurable: true,
    });

    Object.defineProperty(window, 'innerWidth', {
      value: 375,
      configurable: true,
    });

    // Mock location.assign
    const mockAssign = jest.fn();
    Object.defineProperty(window, 'location', {
      value: {
        hostname: 'localhost',
        pathname: '/dashboard',
        assign: mockAssign,
      },
      configurable: true,
    });

    // Mock signInWithPopup to fail so it falls back to redirect
    signInWithPopup.mockRejectedValueOnce(new Error('Popup failed'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    await act(async () => {
      screen.getByTestId('signin').click();
    });

    expect(mockAssign).toHaveBeenCalledWith('/auth/callback?start=1');
    expect(window.sessionStorage.setItem).toHaveBeenCalledWith('preAuthUrl', '/dashboard');
  });

  test('should handle popup blocked error with redirect fallback', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      configurable: true,
    });

    Object.defineProperty(window, 'innerWidth', {
      value: 1200,
      configurable: true,
    });

    const mockAssign = jest.fn();
    Object.defineProperty(window, 'location', {
      value: {
        pathname: '/dashboard',
        assign: mockAssign,
      },
      configurable: true,
    });

    const error = new Error('Popup blocked');
    error.code = 'auth/popup-blocked';
    signInWithPopup.mockRejectedValue(error);

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    await act(async () => {
      screen.getByTestId('signin').click();
    });

    expect(signInWithPopup).toHaveBeenCalled();
    expect(mockAssign).toHaveBeenCalledWith('/auth/callback?start=1');
  });

  test('should handle logout', async () => {
    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // First authenticate user
    await act(async () => {
      authStateCallback(mockUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent(mockUser.email);
    });

    // Then logout
    signOut.mockResolvedValue();

    await act(async () => {
      screen.getByTestId('logout').click();
    });

    expect(signOut).toHaveBeenCalled();
  });

  test('should handle logout error', async () => {
    const logoutError = new Error('Logout failed');
    signOut.mockImplementation(() => Promise.reject(logoutError));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    await act(async () => {
      try {
        await screen.getByTestId('logout').click();
      } catch (error) {
        // Error is expected
      }
    });

    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('Logout failed');
    });
  });

  test('should handle redirect result on initialization', async () => {
    getRedirectResult.mockResolvedValue({
      user: mockUser,
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(getRedirectResult).toHaveBeenCalled();
    });

    expect(window.sessionStorage.setItem).toHaveBeenCalledWith('redirectLoginSuccess', 'true');
    expect(window.sessionStorage.setItem).toHaveBeenCalledWith('justCompletedOAuth', 'true');
  });

  test('should handle redirect result error gracefully', async () => {
    const error = new Error('No auth event');
    error.code = 'auth/no-auth-event';
    getRedirectResult.mockRejectedValue(error);

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(getRedirectResult).toHaveBeenCalled();
    });

    // Should not show error for benign cases
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(screen.getByTestId('error')).toHaveTextContent('null');
  });

  test('should handle anonymous auth when enabled', async () => {
    // Mock environment variable
    const originalEnv = process.env.REACT_APP_ENABLE_ANON_AUTH;
    process.env.REACT_APP_ENABLE_ANON_AUTH = 'true';

    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    signInAnonymously.mockResolvedValue({ user: mockAnonymousUser });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Simulate no user (should trigger anonymous auth)
    await act(async () => {
      authStateCallback(null);
    });

    expect(signInAnonymously).toHaveBeenCalled();

    // Restore environment
    process.env.REACT_APP_ENABLE_ANON_AUTH = originalEnv;
  });

  test('should handle anonymous auth failure gracefully', async () => {
    const originalEnv = process.env.REACT_APP_ENABLE_ANON_AUTH;
    process.env.REACT_APP_ENABLE_ANON_AUTH = 'true';

    let authStateCallback;
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authStateCallback = callback;
      return unsubscribeMock;
    });

    signInAnonymously.mockRejectedValue(new Error('Anonymous auth failed'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await act(async () => {
      authStateCallback(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('Anonymous auth failed');
    });

    process.env.REACT_APP_ENABLE_ANON_AUTH = originalEnv;
  });
});