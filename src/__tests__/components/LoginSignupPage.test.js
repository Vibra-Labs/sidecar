/**
 * Test Suite: LoginSignupPage Component
 *
 * Covers initial view selection (/signup, ?mode=signup), the simplified
 * signup form, and post-login redirects.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import LoginSignupPage, { getGoogleButtonWidth, deriveNameFromEmail } from '../../pages/LoginSignupPage';

const mockNavigate = jest.fn();

// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

const mockAuthContext = {
  signInWithGoogleCredential: jest.fn(),
  signUpWithEmail: jest.fn(),
  signInWithEmail: jest.fn(),
  error: null,
  currentUser: null,
  emailVerified: false,
  isEmailPasswordUser: false,
};

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockAuthContext,
}));

jest.mock('../../utils/environment', () => ({
  isDevelopmentEnvironment: () => false,
}));

jest.mock('../../utils/errorHandler', () => ({
  sanitizeErrorMessage: (error) => error.message || 'An error occurred',
}));

jest.mock('../../components/SEO', () => () => null);

jest.mock('../../services/referralService', () => ({
  __esModule: true,
  default: { applyCode: jest.fn() },
}));
// eslint-disable-next-line import/first
import referralService from '../../services/referralService';
// eslint-disable-next-line import/first
import analyticsService from '../../services/analyticsService';

// Global test setup replaces sessionStorage with jest.fn stubs; back them with a Map here.
const installSessionStorage = () => {
  const store = new Map();
  window.sessionStorage.getItem.mockImplementation((key) => (store.has(key) ? store.get(key) : null));
  window.sessionStorage.setItem.mockImplementation((key, value) => store.set(key, String(value)));
  window.sessionStorage.removeItem.mockImplementation((key) => store.delete(key));
};

const renderPage = (ui, initialEntry = '/login') =>
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </MantineProvider>
  );

describe('LoginSignupPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockAuthContext, {
      currentUser: null,
      emailVerified: false,
      isEmailPasswordUser: false,
      error: null,
    });
    mockAuthContext.signUpWithEmail.mockResolvedValue({});
    mockAuthContext.signInWithEmail.mockResolvedValue({});
    referralService.applyCode.mockResolvedValue({ success: true });
    installSessionStorage();
  });

  describe('initial view', () => {
    test('renders the login view by default', () => {
      renderPage(<LoginSignupPage />);
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    });

    test('renders the signup view when initialView="signup"', () => {
      renderPage(<LoginSignupPage initialView="signup" />, '/signup');
      expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument();
    });

    test('renders the signup view when ?mode=signup is present', () => {
      renderPage(<LoginSignupPage />, '/login?mode=signup');
      expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument();
    });
  });

  describe('signup form', () => {
    test('links the Terms checkbox to /terms', () => {
      renderPage(<LoginSignupPage initialView="signup" />, '/signup');
      expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    });

    test('submits with only email, password and terms', async () => {
      renderPage(<LoginSignupPage initialView="signup" />, '/signup');

      fireEvent.change(screen.getByPlaceholderText(/email address/i), {
        target: { value: 'jane.doe@example.com' },
      });
      fireEvent.change(screen.getByPlaceholderText(/create password/i), {
        target: { value: 'StrongPass1' },
      });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      await waitFor(() => {
        expect(mockAuthContext.signUpWithEmail).toHaveBeenCalledWith(
          'jane.doe@example.com',
          'StrongPass1',
          'Jane Doe',
          expect.objectContaining({ color: expect.any(String) })
        );
      });
    });
  });

  test.each([
    [360, 280], // shrinks to fit narrow viewports
    [1440, 340], // capped on wide viewports
    [100, 200], // never below 200px
  ])('Google button width for a %ipx viewport is %ipx', (viewport, expected) => {
    expect(getGoogleButtonWidth(viewport)).toBe(expected);
  });

  describe('deriveNameFromEmail', () => {
    test('title-cases the local part of the email', () => {
      expect(deriveNameFromEmail('jane.doe@example.com')).toBe('Jane Doe');
      expect(deriveNameFromEmail('bob_smith-jr@example.com')).toBe('Bob Smith Jr');
    });

    test('falls back to User for empty input', () => {
      expect(deriveNameFromEmail('')).toBe('User');
    });
  });

  describe('post-login redirect', () => {
    test('returns the user to location.state.from after login', () => {
      Object.assign(mockAuthContext, {
        currentUser: { uid: 'u1' },
        emailVerified: true,
      });
      render(
        <MantineProvider>
          <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/app/queue' } } }]}>
            <LoginSignupPage />
          </MemoryRouter>
        </MantineProvider>
      );
      expect(mockNavigate).toHaveBeenCalledWith('/app/queue', { replace: true });
    });

    test('falls back to the dashboard when no from state exists', () => {
      Object.assign(mockAuthContext, {
        currentUser: { uid: 'u1' },
        emailVerified: true,
      });
      renderPage(<LoginSignupPage />);
      expect(mockNavigate).toHaveBeenCalledWith('/app/dashboard', { replace: true });
    });
  });

  describe('Google sign-in error', () => {
    test('shows an error and tracks it with event properties', () => {
      analyticsService.trackEvent = jest.fn();
      // The global mock only exposes onSuccess; render a button that triggers onError
      const googleOAuth = require('@react-oauth/google');
      const originalGoogleLogin = googleOAuth.GoogleLogin;
      googleOAuth.GoogleLogin = ({ onError }) => (
        <button type="button" onClick={() => onError()}>Trigger Google error</button>
      );
      renderPage(<LoginSignupPage />);

      fireEvent.click(screen.getByRole('button', { name: 'Trigger Google error' }));

      expect(screen.getByText('Google sign-in failed. Please try again.')).toBeInTheDocument();
      expect(analyticsService.trackEvent).toHaveBeenCalledWith('login', {
        label: 'google_login_error',
        error: 'google_auth_failed',
      });
      googleOAuth.GoogleLogin = originalGoogleLogin;
    });
  });

  describe('referral links', () => {
    const fillAndSubmitSignup = () => {
      fireEvent.change(screen.getByPlaceholderText(/email address/i), { target: { value: 'new@example.com' } });
      fireEvent.change(screen.getByPlaceholderText(/create password/i), { target: { value: 'StrongPass1' } });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    };

    test('applies ?ref= code once after email signup, then clears it', async () => {
      renderPage(<LoginSignupPage initialView="signup" />, '/signup?ref=FRIEND42');
      expect(sessionStorage.getItem('pending_referral_code')).toBe('FRIEND42');

      fillAndSubmitSignup();

      await waitFor(() => expect(referralService.applyCode).toHaveBeenCalledWith('FRIEND42'));
      expect(referralService.applyCode).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem('pending_referral_code')).toBeNull();
    });

    test('keeps a code captured on /login for a signup after switching tabs', async () => {
      renderPage(<LoginSignupPage />, '/login?ref=FRIEND42');
      fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

      fillAndSubmitSignup();

      await waitFor(() => expect(referralService.applyCode).toHaveBeenCalledWith('FRIEND42'));
    });

    test('a rejected code does not break signup', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      referralService.applyCode.mockRejectedValue(new Error('You cannot use your own referral code'));
      renderPage(<LoginSignupPage initialView="signup" />, '/signup?ref=MINE');

      fillAndSubmitSignup();

      await waitFor(() => expect(referralService.applyCode).toHaveBeenCalled());
      expect(screen.queryByText(/own referral code/i)).not.toBeInTheDocument();
      expect(sessionStorage.getItem('pending_referral_code')).toBeNull();
      consoleSpy.mockRestore();
    });

    test('does not apply a code on plain sign in', async () => {
      renderPage(<LoginSignupPage />, '/login?ref=FRIEND42');
      fireEvent.change(screen.getByPlaceholderText(/email address/i), { target: { value: 'old@example.com' } });
      fireEvent.change(screen.getByPlaceholderText(/^password$/i), { target: { value: 'whatever' } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

      await waitFor(() => expect(mockAuthContext.signInWithEmail).toHaveBeenCalled());
      expect(referralService.applyCode).not.toHaveBeenCalled();
    });
  });
});
