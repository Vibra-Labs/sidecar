import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconAlertCircle, IconCheck, IconInfoCircle } from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import './landing/PublicLayout.css';
import '../pages/Auth.css';

/**
 * Shared frame for sign-in, sign-up and onboarding screens:
 * logo mark + wordmark (links home) above a centered column.
 * `width` sets the column's max width (card pages use the default 420px).
 */
export interface AuthShellProps {
  children: React.ReactNode;
  width?: number | string;
}

export function AuthShell({ children, width = 420 }: AuthShellProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="auth-page">
      <Link to="/" className="lp-logo auth-logo" aria-label={t('auth.shell.homeLabel', { defaultValue: 'Sidecar home' })}>
        <span className="lp-logo-mark" aria-hidden="true" />
        <span>Sidecar</span>
      </Link>
      <main className="auth-main" style={{ maxWidth: width }}>
        {children}
      </main>
    </div>
  );
}

export type AuthAlertTone = 'danger' | 'warning' | 'success' | 'info';

const ALERT_ICONS: Record<AuthAlertTone, TablerIcon> = {
  danger: IconAlertCircle,
  warning: IconAlertCircle,
  success: IconCheck,
  info: IconInfoCircle,
};

// Inline message box tinted with the design tokens (danger | warning | success | info)
export interface AuthAlertProps {
  tone?: AuthAlertTone;
  children: React.ReactNode;
}

export function AuthAlert({ tone = 'danger', children }: AuthAlertProps): JSX.Element {
  const Icon: TablerIcon = ALERT_ICONS[tone] || IconAlertCircle;
  return (
    <div role="alert" className={`auth-alert is-${tone}`}>
      <Icon size={16} aria-hidden="true" className="auth-alert-icon" />
      <div>{children}</div>
    </div>
  );
}

export default AuthShell;
