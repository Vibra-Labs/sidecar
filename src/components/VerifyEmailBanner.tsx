import React, { useState } from 'react';
import { Button, CloseButton } from '@mantine/core';
import { IconMailExclamation } from '@tabler/icons-react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { notifications } from '@mantine/notifications';
import { useAuth } from '../contexts/AuthContext';
import { sanitizeErrorMessage } from '../utils/errorHandler';

const DISMISSED_KEY = 'verifyEmailBannerDismissed';

const readDismissed = (): boolean => {
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY) === 'true';
  } catch (error) {
    console.error('Failed to read banner state:', error);
    return false;
  }
};

const writeDismissed = (): void => {
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, 'true');
  } catch (error) {
    console.error('Failed to save banner state:', error);
  }
};

/**
 * Soft email-verification prompt shown to unverified email/password users.
 * Dismissable per browser session; publishing stays gated until verified.
 */
const VerifyEmailBanner = (): JSX.Element | null => {
  const { t } = useTranslation();
  const { currentUser, isEmailPasswordUser, emailVerified, resendVerificationEmail } = useAuth();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState<boolean>(readDismissed);
  const [resending, setResending] = useState<boolean>(false);

  const isInApp = pathname.startsWith('/app');
  if (!isInApp || !currentUser || !isEmailPasswordUser || emailVerified || dismissed) {
    return null;
  }

  const handleResend = async (): Promise<void> => {
    setResending(true);
    try {
      await resendVerificationEmail();
      notifications.show({
        title: t('verifyEmail.sentTitle', { defaultValue: 'Email Sent' }),
        message: t('verifyEmail.sentMessage', { defaultValue: 'Verification email has been sent. Check your inbox.' }),
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to resend verification email:', error);
      notifications.show({
        title: t('verifyEmail.sendFailedTitle', { defaultValue: 'Failed to Send Email' }),
        message: sanitizeErrorMessage(error),
        color: 'red',
      });
    } finally {
      setResending(false);
    }
  };

  const handleDismiss = (): void => {
    writeDismissed();
    setDismissed(true);
  };

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        padding: '8px 16px',
        background: 'var(--warning-soft)',
        color: 'var(--ink)',
        borderBottom: '1px solid var(--line)',
        fontSize: 14,
        lineHeight: '20px',
      }}
    >
      <IconMailExclamation size={18} aria-hidden="true" style={{ color: 'var(--warning)', flex: 'none' }} />
      <span style={{ flex: '1 1 240px', minWidth: 0, overflowWrap: 'anywhere' }}>
        {t('verifyEmail.banner.message', {
          defaultValue: 'Verify your email to publish and schedule posts. We sent a link to',
        })}{' '}
        <strong>{currentUser.email}</strong>.
      </span>
      <Button size="xs" variant="default" loading={resending} onClick={handleResend}>
        {t('verifyEmail.banner.resend', { defaultValue: 'Resend email' })}
      </Button>
      <CloseButton size="sm" aria-label={t('verifyEmail.banner.dismiss', { defaultValue: 'Dismiss' })} onClick={handleDismiss} />
    </div>
  );
};

export default VerifyEmailBanner;
