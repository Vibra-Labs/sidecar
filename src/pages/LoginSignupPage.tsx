import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import {
  Button,
  TextInput,
  PasswordInput,
  Checkbox,
  Anchor,
  useComputedColorScheme,
} from '@mantine/core';
import { GoogleLogin } from '@react-oauth/google';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import type { AvatarSelection, GoogleCredentialResponse } from '../contexts/AuthContext';
import analyticsService from '../services/analyticsService';
import { isDevelopmentEnvironment } from '../utils/environment';
import { sanitizeErrorMessage } from '../utils/errorHandler';
import SEO from '../components/SEO';
import { AuthShell, AuthAlert } from '../components/AuthShell';
import { applyPendingReferral, captureReferralCode, isNewlyCreatedUser } from '../utils/referral';
import { calculatePasswordStrength, getPasswordStrengthLevel } from '../utils/passwordStrength';

declare global {
  interface Window {
    gtag_report_conversion?: () => void;
  }
}

export type AuthView = 'login' | 'signup';

export interface LoginSignupPageProps {
  initialView?: AuthView;
}

interface LoginLocationState {
  from?: { pathname?: string };
}

// Default avatar used for email signups (name is derived from the email)
const DEFAULT_AVATAR: AvatarSelection = { id: 'purple', color: '#7c3aed', emoji: '😊' };

// Google button fills the form card; shrinks on narrow screens (page gutter + card padding = 80px)
const GOOGLE_BUTTON_MAX_WIDTH = 340;
const MIN_PASSWORD_LENGTH = 8;
export const getGoogleButtonWidth = (viewportWidth: number): number =>
  Math.max(200, Math.min(GOOGLE_BUTTON_MAX_WIDTH, viewportWidth - 80));

// "jane.doe" -> "Jane Doe"
export const deriveNameFromEmail = (email: string | null | undefined): string => {
  const localPart = (email || '').split('@')[0];
  const words = localPart.split(/[._\-+]+/).filter(Boolean);
  if (words.length === 0) return 'User';
  return words.map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ').slice(0, 50);
};

const LoginSignupPage = ({ initialView = 'login' }: LoginSignupPageProps): JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const colorScheme = useComputedColorScheme('light');
  const {
    signInWithGoogleCredential,
    signUpWithEmail,
    signInWithEmail,
    error: authError,
    currentUser,
  } = useAuth();

  // View state - 'login' or 'signup'
  const [view, setView] = useState<AuthView>(
    searchParams.get('mode') === 'signup' ? 'signup' : initialView
  );

  // Form states
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [acceptTerms, setAcceptTerms] = useState<boolean>(false);

  // UI states
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [googleButtonWidth, setGoogleButtonWidth] = useState<number>(GOOGLE_BUTTON_MAX_WIDTH);

  // Validation states
  const [emailError, setEmailError] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string>('');

  const passwordStrength = calculatePasswordStrength(password);
  const strengthLevel = getPasswordStrengthLevel(passwordStrength);

  useEffect(() => {
    const updateGoogleButtonWidth = (): void => setGoogleButtonWidth(getGoogleButtonWidth(window.innerWidth));
    updateGoogleButtonWidth();
    window.addEventListener('resize', updateGoogleButtonWidth);
    return () => window.removeEventListener('resize', updateGoogleButtonWidth);
  }, []);

  // Redirect if already logged in (unverified users may use the app; publishing is gated)
  useEffect(() => {
    if (currentUser) {
      const from = (location.state as LoginLocationState | null)?.from?.pathname;
      navigate(from || '/app/dashboard', { replace: true });
    }
  }, [currentUser, location.state, navigate]);

  // Remember a `?ref=CODE` referral link so it is applied once the account is created
  useEffect(() => {
    captureReferralCode(location.search);
  }, [location.search]);

  // Track page view
  useEffect(() => {
    analyticsService.trackPageView('Login Page', '/login');
    analyticsService.trackFunnelSignup('3_auth_page_viewed', {
      timestamp: new Date().toISOString()
    });
  }, []);

  // Step 4: the visitor is looking at the signup form (landed on it or switched to it)
  useEffect(() => {
    if (view === 'signup') {
      analyticsService.trackFunnelSignup('4_signup_started', { method: 'email' });
      analyticsService.trackSignupStarted?.('email');
    }
  }, [view]);

  // Validation functions
  const validateEmail = (value: string): string => {
    if (!value) return t('auth.errors.emailRequired', { defaultValue: 'Email is required' });
    if (value.length > 254) return t('auth.errors.emailTooLong', { defaultValue: 'Email is too long' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return t('auth.errors.emailInvalid', { defaultValue: 'Invalid email format' });
    return '';
  };

  const validatePassword = (value: string, isSignup: boolean = false): string => {
    if (!value) return t('auth.errors.passwordRequired', { defaultValue: 'Password is required' });
    if (isSignup) {
      if (value.length < MIN_PASSWORD_LENGTH) {
        return t('auth.errors.passwordMinLength', {
          defaultValue: 'Password must be at least {{min}} characters',
          min: MIN_PASSWORD_LENGTH,
        });
      }
      if (!/[a-z]/.test(value)) return t('auth.errors.passwordLowercase', { defaultValue: 'Password must contain a lowercase letter' });
      if (!/[A-Z]/.test(value)) return t('auth.errors.passwordUppercase', { defaultValue: 'Password must contain an uppercase letter' });
      if (!/[0-9]/.test(value)) return t('auth.errors.passwordNumber', { defaultValue: 'Password must contain a number' });
    }
    return '';
  };

  // Handle email sign in
  const handleEmailSignIn = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');

    const emailErr = validateEmail(email);
    const passwordErr = validatePassword(password);
    setEmailError(emailErr);
    setPasswordError(passwordErr);

    if (emailErr || passwordErr) return;

    setLoading(true);
    try {
      await signInWithEmail(email, password);
      analyticsService.trackLogin('email', null);
    } catch (err) {
      console.error('Email sign-in error:', err);
      setError(sanitizeErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // Handle email sign up
  const handleEmailSignUp = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');

    const emailErr = validateEmail(email);
    const passwordErr = validatePassword(password, true);
    setEmailError(emailErr);
    setPasswordError(passwordErr);

    if (emailErr || passwordErr) return;

    if (!acceptTerms) {
      setError(t('auth.errors.acceptTerms', { defaultValue: 'Please accept the Terms of Service and Privacy Policy' }));
      return;
    }

    setLoading(true);
    try {
      await signUpWithEmail(email, password, deriveNameFromEmail(email), DEFAULT_AVATAR);
      // 5_signup_completed is tracked in AuthContext once the profile exists
      await applyPendingReferral();
    } catch (err) {
      console.error('Email sign-up error:', err);
      setError(sanitizeErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // Handle Google login
  const handleGoogleSuccess = async (credentialResponse: GoogleCredentialResponse): Promise<void> => {
    try {
      setLoading(true);
      setError('');
      const result = await signInWithGoogleCredential(credentialResponse);

      if (result && result.email) {
        analyticsService.trackLogin('google', result.uid);

        // Google sign-in also creates accounts; only credit a referral for brand-new users.
        // Awaited so the full-page redirect below doesn't cancel the request.
        if (isNewlyCreatedUser(result)) {
          await applyPendingReferral();
        }

        if (window.gtag_report_conversion) {
          window.gtag_report_conversion();
        }

        setTimeout(() => {
          window.location.assign('/app/dashboard');
        }, 500);
      }
    } catch (err) {
      console.error('Google sign-in error:', err);
      if ((err as { code?: string }).code === 'auth/account-exists-with-different-credential') {
        setError(t('auth.errors.accountExistsDifferentCredential', {
          defaultValue: 'An account already exists with this email. Please sign in with your email and password first, then link Google from Settings.',
        }));
      } else {
        setError(sanitizeErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleError = (): void => {
    setError(t('auth.errors.googleFailed', { defaultValue: 'Google sign-in failed. Please try again.' }));
    analyticsService.trackEvent('login', { label: 'google_login_error', error: 'google_auth_failed' });
  };

  // Clear form when switching views
  const switchView = (newView: AuthView): void => {
    setView(newView);
    setError('');
    setEmailError('');
    setPasswordError('');
  };

  const isLogin = view === 'login';
  const inputProps: { disabled: boolean; size: 'md' } = { disabled: loading, size: 'md' };
  const title = isLogin
    ? t('auth.login.title', { defaultValue: 'Sign in' })
    : t('auth.signup.title', { defaultValue: 'Create account' });
  const strengthLabel = t(`auth.strength.${strengthLevel.label.toLowerCase()}`, { defaultValue: strengthLevel.label });

  return (
    <>
      <SEO
        title={title}
        description={t('auth.seoDescription', {
          defaultValue: 'Sign in or create an account to access your social media dashboard',
        })}
      />

      <AuthShell>
        <div className="sc-card auth-card auth-stack">
          <div>
            <h1 className="auth-title">{title}</h1>
            <p className="auth-sub">
              {isLogin
                ? t('auth.login.subtitle', { defaultValue: 'Welcome back. Sign in to your Sidecar account.' })
                : t('auth.signup.subtitle', { defaultValue: 'Start on the free plan. No credit card required.' })}
            </p>
          </div>

          {isDevelopmentEnvironment() && (
            <AuthAlert tone="warning">
              {t('auth.devEnvironment', { defaultValue: 'Dev environment - Admin access only' })}
            </AuthAlert>
          )}

          {(error || authError) && <AuthAlert>{error || authError}</AuthAlert>}

          <div className="auth-google">
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={handleGoogleError}
              type="standard"
              size="large"
              text={isLogin ? 'continue_with' : 'signup_with'}
              width={googleButtonWidth}
              theme={colorScheme === 'dark' ? 'filled_black' : 'outline'}
            />
          </div>

          <div className="auth-divider">{t('auth.or', { defaultValue: 'or' })}</div>

          <form onSubmit={isLogin ? handleEmailSignIn : handleEmailSignUp} noValidate className="auth-stack">
            <TextInput
              {...inputProps}
              label={t('auth.emailLabel', { defaultValue: 'Email' })}
              placeholder={t('auth.emailAddressPlaceholder', { defaultValue: 'Email address' })}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setEmail(e.target.value);
                setEmailError('');
              }}
              error={emailError}
              maxLength={254}
            />

            <div>
              <PasswordInput
                {...inputProps}
                label={t('auth.passwordLabel', { defaultValue: 'Password' })}
                placeholder={isLogin
                  ? t('auth.login.passwordPlaceholder', { defaultValue: 'Password' })
                  : t('auth.signup.passwordPlaceholder', { defaultValue: 'Create password' })}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                description={isLogin ? undefined : t('auth.signup.passwordHint', {
                  defaultValue: 'At least {{min}} characters, with upper and lower case letters and a number.',
                  min: MIN_PASSWORD_LENGTH,
                })}
                value={password}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setPassword(e.target.value);
                  setPasswordError('');
                }}
                error={passwordError}
              />
              {!isLogin && password && (
                <div className="auth-meter">
                  <div
                    className="auth-meter-track"
                    role="progressbar"
                    aria-label={t('auth.passwordStrength', { defaultValue: 'Password strength' })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={passwordStrength}
                    aria-valuetext={strengthLabel}
                  >
                    <div
                      className="auth-meter-fill"
                      style={{ width: `${passwordStrength}%`, background: strengthLevel.color }}
                    />
                  </div>
                  <span>{strengthLabel}</span>
                </div>
              )}
            </div>

            {isLogin ? (
              <div className="auth-row-end">
                <Link to="/forgot-password" className="sc-link">
                  {t('auth.login.forgotPassword', { defaultValue: 'Forgot password?' })}
                </Link>
              </div>
            ) : (
              <Checkbox
                size="sm"
                label={
                  <span>
                    {t('auth.signup.agreeTo', { defaultValue: 'I agree to the' })}{' '}
                    <Anchor href="/terms" target="_blank" inherit c="var(--accent-ink)">
                      {t('auth.signup.terms', { defaultValue: 'Terms' })}
                    </Anchor>{' '}
                    {t('auth.signup.and', { defaultValue: 'and' })}{' '}
                    <Anchor href="/privacy" target="_blank" inherit c="var(--accent-ink)">
                      {t('auth.signup.privacy', { defaultValue: 'Privacy Policy' })}
                    </Anchor>
                  </span>
                }
                checked={acceptTerms}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAcceptTerms(e.currentTarget.checked)}
                disabled={loading}
              />
            )}

            <Button type="submit" fullWidth size="md" loading={loading}>
              {isLogin
                ? t('auth.login.submit', { defaultValue: 'Sign in' })
                : t('auth.signup.submit', { defaultValue: 'Create account' })}
            </Button>
          </form>
        </div>

        <p className="auth-foot">
          {isLogin
            ? t('auth.login.noAccount', { defaultValue: "Don't have an account?" })
            : t('auth.signup.haveAccount', { defaultValue: 'Already have an account?' })}{' '}
          <button type="button" className="sc-link" onClick={() => switchView(isLogin ? 'signup' : 'login')}>
            {isLogin
              ? t('auth.login.switchToSignup', { defaultValue: 'Sign up' })
              : t('auth.signup.switchToLogin', { defaultValue: 'Sign in' })}
          </button>
        </p>
      </AuthShell>
    </>
  );
};

export default LoginSignupPage;
