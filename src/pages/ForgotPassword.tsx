import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TextInput, Button } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { sanitizeErrorMessage } from '../utils/errorHandler';
import SEO from '../components/SEO';
import { AuthShell, AuthAlert } from '../components/AuthShell';

const ForgotPassword = (): JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { resetPassword, currentUser } = useAuth();

  const [email, setEmail] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<boolean>(false);
  const [emailError, setEmailError] = useState<string>('');

  // Redirect if already logged in
  useEffect(() => {
    if (currentUser) {
      navigate('/app/dashboard', { replace: true });
    }
  }, [currentUser, navigate]);

  const validateEmail = (value: string): string => {
    if (!value) return t('auth.errors.emailRequired', { defaultValue: 'Email is required' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return t('auth.errors.emailInvalid', { defaultValue: 'Invalid email format' });
    return '';
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');
    setSuccess(false);

    const emailErr = validateEmail(email);
    setEmailError(emailErr);
    if (emailErr) return;

    setLoading(true);

    // Security: Add consistent delay to prevent timing-based email enumeration
    const startTime = Date.now();
    const minResponseTime = 1000; // Minimum 1 second response time

    try {
      await resetPassword(email);
      // Wait for minimum response time before showing success
      const elapsed = Date.now() - startTime;
      if (elapsed < minResponseTime) {
        await new Promise(resolve => setTimeout(resolve, minResponseTime - elapsed));
      }
      setSuccess(true);
    } catch (err) {
      console.error('Password reset error:', err);
      // Don't reveal if email exists or not for security
      // Firebase throws 'auth/user-not-found' but we show generic message
      // Wait for minimum response time to prevent timing attacks
      const elapsed = Date.now() - startTime;
      if (elapsed < minResponseTime) {
        await new Promise(resolve => setTimeout(resolve, minResponseTime - elapsed));
      }

      if ((err as { code?: string }).code === 'auth/user-not-found') {
        // Still show success to prevent email enumeration
        setSuccess(true);
      } else {
        setError(sanitizeErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <SEO
        title={t('auth.reset.seoTitle', { defaultValue: 'Reset password' })}
        description={t('auth.reset.seoDescription', { defaultValue: 'Reset your Sidecar account password' })}
      />

      <AuthShell>
        <Link to="/login" className="sc-link auth-back">
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('auth.reset.backToSignIn', { defaultValue: 'Back to Sign In' })}
        </Link>

        <div className="sc-card auth-card auth-stack">
          <div>
            <h1 className="auth-title">{t('auth.reset.title', { defaultValue: 'Reset your password' })}</h1>
            <p className="auth-sub">
              {t('auth.reset.subtitle', { defaultValue: "Enter your email and we'll send you a reset link." })}
            </p>
          </div>

          {success && (
            <AuthAlert tone="success">
              {t('auth.reset.success', {
                defaultValue: "If an account exists with this email, you'll receive a password reset link shortly. Check your inbox and spam folder.",
              })}
            </AuthAlert>
          )}

          {error && <AuthAlert>{error}</AuthAlert>}

          {!success ? (
            <form onSubmit={handleSubmit} noValidate className="auth-stack">
              <TextInput
                label={t('auth.emailLabel', { defaultValue: 'Email' })}
                placeholder={t('auth.reset.emailPlaceholder', { defaultValue: 'your@email.com' })}
                type="email"
                autoComplete="email"
                size="md"
                value={email}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setEmail(e.target.value);
                  setEmailError('');
                }}
                error={emailError}
                required
                disabled={loading}
              />

              <Button type="submit" fullWidth size="md" loading={loading}>
                {t('auth.reset.sendLink', { defaultValue: 'Send Reset Link' })}
              </Button>
            </form>
          ) : (
            <div className="auth-actions">
              <Button component={Link} to="/login" fullWidth size="md">
                {t('auth.reset.returnToSignIn', { defaultValue: 'Return to Sign In' })}
              </Button>
              <Button
                variant="subtle"
                color="gray"
                fullWidth
                size="md"
                onClick={() => {
                  setSuccess(false);
                  setEmail('');
                }}
              >
                {t('auth.reset.tryDifferentEmail', { defaultValue: 'Try a different email' })}
              </Button>
            </div>
          )}
        </div>
      </AuthShell>
    </>
  );
};

export default ForgotPassword;
