import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '@mantine/core';
import { IconMail, IconRefresh, IconLogout, IconCheck } from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { notifications } from '@mantine/notifications';
import { sanitizeErrorMessage } from '../utils/errorHandler';
import { AuthShell, AuthAlert } from '../components/AuthShell';

// Mask email for privacy with improved handling for short emails
const maskEmail = (email: string | null | undefined): string => {
  if (!email) return '';
  const parts = email.split('@');
  if (parts.length !== 2) return '***@***.***';

  const [localPart, domain] = parts;

  // Handle very short local parts securely
  if (localPart.length <= 1) {
    return `*@${domain}`;
  }
  if (localPart.length <= 2) {
    return `${localPart[0]}*@${domain}`;
  }
  if (localPart.length <= 4) {
    return `${localPart[0]}**${localPart[localPart.length - 1]}@${domain}`;
  }
  return `${localPart[0]}***${localPart[localPart.length - 1]}@${domain}`;
};

// Rate limiting constants
const MAX_VERIFICATION_CHECKS = 60; // Maximum auto-polls (5 min at 5s intervals)
let verificationCheckCount: number = 0;

const EmailVerificationPending = (): JSX.Element | null => {
  const { t } = useTranslation();
  const { currentUser, resendVerificationEmail, refreshUser, logout, emailVerified } = useAuth();
  const navigate = useNavigate();

  const [resending, setResending] = useState<boolean>(false);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [checking, setChecking] = useState<boolean>(false);
  const [resendSuccess, setResendSuccess] = useState<boolean>(false);

  // Redirect if already verified or not logged in
  useEffect(() => {
    if (!currentUser) {
      navigate('/login', { replace: true });
      return;
    }
    if (emailVerified) {
      navigate('/app/dashboard', { replace: true });
    }
  }, [currentUser, emailVerified, navigate]);

  // Auto-poll for verification every 5 seconds with rate limiting
  useEffect(() => {
    if (!currentUser || emailVerified) return;

    // Reset counter on mount
    verificationCheckCount = 0;

    const interval = setInterval(async (): Promise<void> => {
      // Rate limiting: stop auto-polling after max checks
      if (verificationCheckCount >= MAX_VERIFICATION_CHECKS) {
        clearInterval(interval);
        return;
      }

      verificationCheckCount++;
      const verified = await refreshUser();
      if (verified) {
        notifications.show({
          title: t('verifyEmail.verifiedTitle', { defaultValue: 'Email Verified!' }),
          message: t('verifyEmail.verifiedMessage', { defaultValue: 'Your email has been verified. Welcome!' }),
          color: 'green',
          icon: <IconCheck size={16} />,
        });
        navigate('/app/dashboard', { replace: true });
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [currentUser, emailVerified, refreshUser, navigate, t]);

  // Cooldown timer
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  const handleResendEmail = useCallback(async (): Promise<void> => {
    if (resendCooldown > 0) return;

    setResending(true);
    setResendSuccess(false);
    try {
      await resendVerificationEmail();
      setResendCooldown(60); // 60 second cooldown
      setResendSuccess(true);
      notifications.show({
        title: t('verifyEmail.sentTitle', { defaultValue: 'Email Sent' }),
        message: t('verifyEmail.sentMessage', { defaultValue: 'Verification email has been sent. Check your inbox.' }),
        color: 'green',
      });
    } catch (error) {
      console.error('Resend verification email error:', error);
      notifications.show({
        title: t('verifyEmail.sendFailedTitle', { defaultValue: 'Failed to Send Email' }),
        message: sanitizeErrorMessage(error),
        color: 'red',
      });
    } finally {
      setResending(false);
    }
  }, [resendCooldown, resendVerificationEmail, t]);

  const handleCheckVerification = useCallback(async (): Promise<void> => {
    setChecking(true);
    try {
      const verified = await refreshUser();
      if (verified) {
        notifications.show({
          title: t('verifyEmail.verifiedTitle', { defaultValue: 'Email Verified!' }),
          message: t('verifyEmail.verifiedMessage', { defaultValue: 'Your email has been verified. Welcome!' }),
          color: 'green',
          icon: <IconCheck size={16} />,
        });
        navigate('/app/dashboard', { replace: true });
      } else {
        notifications.show({
          title: t('verifyEmail.notVerifiedTitle', { defaultValue: 'Not Yet Verified' }),
          message: t('verifyEmail.notVerifiedMessage', { defaultValue: 'Please click the link in your email to verify your account.' }),
          color: 'yellow',
        });
      }
    } catch (error) {
      console.error('Check verification error:', error);
      notifications.show({
        title: t('verifyEmail.errorTitle', { defaultValue: 'Error' }),
        message: sanitizeErrorMessage(error),
        color: 'red',
      });
    } finally {
      setChecking(false);
    }
  }, [refreshUser, navigate, t]);

  const handleSignOut = useCallback(async (): Promise<void> => {
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      console.error('Logout error:', error);
    }
  }, [logout, navigate]);

  if (!currentUser) {
    return null; // Will redirect via useEffect
  }

  return (
    <AuthShell>
      <div className="sc-card auth-card auth-stack auth-center">
        <span className="auth-icon" aria-hidden="true">
          <IconMail size={24} />
        </span>

        <div>
          <h1 className="auth-title">{t('verifyEmail.title', { defaultValue: 'Check your email' })}</h1>
          <p className="auth-sub">{t('verifyEmail.sentTo', { defaultValue: 'We sent a verification email to' })}</p>
          <p className="auth-email">{maskEmail(currentUser.email)}</p>
        </div>

        <AuthAlert tone="info">
          {t('verifyEmail.instructions', {
            defaultValue: "Click the link in your email to verify your account. Check your spam folder if you don't see it.",
          })}
        </AuthAlert>

        {resendSuccess && (
          <AuthAlert tone="success">
            {t('verifyEmail.resendSuccess', { defaultValue: 'Verification email sent! Check your inbox.' })}
          </AuthAlert>
        )}

        <div className="auth-actions">
          <Button
            fullWidth
            size="md"
            leftSection={<IconRefresh size={18} />}
            onClick={handleCheckVerification}
            loading={checking}
          >
            {t('verifyEmail.iveVerified', { defaultValue: "I've verified my email" })}
          </Button>
          <Button
            fullWidth
            size="md"
            variant="default"
            leftSection={<IconMail size={18} />}
            onClick={handleResendEmail}
            loading={resending}
            disabled={resendCooldown > 0}
          >
            {resendCooldown > 0
              ? t('verifyEmail.resendIn', { defaultValue: 'Resend in {{seconds}}s', seconds: resendCooldown })
              : t('verifyEmail.resend', { defaultValue: 'Resend verification email' })}
          </Button>
        </div>

        <hr className="auth-sep" />

        {/* Unverified users can use the app; only publishing waits for verification */}
        <div className="auth-actions-row">
          <Button variant="subtle" size="sm" onClick={() => navigate('/app/dashboard')}>
            {t('verifyEmail.continue', { defaultValue: 'Continue to Sidecar' })}
          </Button>
          <Button
            variant="subtle"
            color="gray"
            leftSection={<IconLogout size={16} />}
            onClick={handleSignOut}
            size="sm"
          >
            {t('verifyEmail.differentAccount', { defaultValue: 'Use a different account' })}
          </Button>
        </div>
        <p className="auth-note">
          {t('verifyEmail.lookAround', {
            defaultValue: 'You can look around now. Publishing posts unlocks once your email is verified.',
          })}
        </p>
      </div>
    </AuthShell>
  );
};

export default EmailVerificationPending;
