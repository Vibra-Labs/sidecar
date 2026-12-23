import React, { useState, useEffect } from 'react';
import { Container, Stack, Group, Button, Loader, Alert, Skeleton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCopy, IconCheck, IconShare, IconAlertCircle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import referralService from '../services/referralService';
import './Referrals.css';

export type ReferralsProps = Record<string, never>;

interface ReferralStats {
  totalReferrals: number;
  pendingReferrals: number;
  freeMonthsEarned: number;
  freeMonthsRemaining: number;
}

interface ReferralCode {
  code?: string;
}

/** One masked referral as rendered in the history list. */
interface ReferralHistoryEntry {
  label?: string;
  status?: string;
  signedUpAt?: string;
  rewardMonths?: number;
}

const EMPTY_STATS: ReferralStats = { totalReferrals: 0, pendingReferrals: 0, freeMonthsEarned: 0, freeMonthsRemaining: 0 };
const COPIED_RESET_MS = 2000;
const HISTORY_SKELETON_ROWS = 3;
const HISTORY_BADGE_CLASS: Record<string, string> = {
  rewarded: 'sc-badge sc-badge-success',
  subscribed: 'sc-badge sc-badge-success',
  pending: 'sc-badge sc-badge-accent',
};

const ReferralHistory = (): JSX.Element => {
  const { t, i18n } = useTranslation();
  const [history, setHistory] = useState<ReferralHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);

  useEffect(() => {
    let isActive = true;
    referralService.getReferralHistory()
      .then((items) => {
        if (isActive) setHistory(items as ReferralHistoryEntry[]);
      })
      .catch((err: unknown) => {
        console.error('Failed to load referral history:', err);
        if (isActive) setHasError(true);
      })
      .finally(() => {
        if (isActive) setIsLoading(false);
      });
    return (): void => { isActive = false; };
  }, []);

  const statusLabels: Record<string, string> = {
    signed_up: t('referrals.history.status.signed_up', 'Signed up'),
    pending: t('referrals.history.status.pending', 'Pending'),
    subscribed: t('referrals.history.status.subscribed', 'Subscribed'),
    rewarded: t('referrals.history.status.rewarded', 'Reward earned'),
    not_eligible: t('referrals.history.status.not_eligible', 'Not eligible'),
  };

  const formatDate = (iso: string | undefined): string => {
    if (!iso) return '';
    const date = new Date(iso);
    return isNaN(date.getTime())
      ? ''
      : date.toLocaleDateString(i18n?.language, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  let body: React.ReactNode;
  if (isLoading) {
    body = Array.from({ length: HISTORY_SKELETON_ROWS }, (_, index) => (
      <div key={index} className="rf-hrow" aria-hidden="true">
        <Skeleton height={14} width="60%" />
        <Skeleton height={22} width={80} />
      </div>
    ));
  } else if (hasError) {
    body = <p className="rf-muted rf-hnote">{t('referrals.history.loadError', 'Could not load your referrals right now.')}</p>;
  } else if (history.length === 0) {
    body = <p className="rf-muted rf-hnote">{t('referrals.history.empty', 'People you refer will show up here.')}</p>;
  } else {
    body = (
      <ul className="rf-hlist">
        {history.map((item, index) => (
          <li key={`${item.signedUpAt}-${index}`} className="rf-hrow">
            <div className="rf-hmain">
              <span className="rf-hname">{item.label || t('referrals.history.anonymous', 'Someone')}</span>
              <span className="rf-muted">
                {item.signedUpAt
                  ? t('referrals.history.signedUpOn', 'Signed up {{date}}', { date: formatDate(item.signedUpAt) })
                  : ''}
              </span>
            </div>
            <div className="rf-hside">
              {item.rewardMonths ? (
                <span className="rf-muted">
                  {t('referrals.history.rewardMonths', '{{count}} free month(s)', { count: item.rewardMonths })}
                </span>
              ) : null}
              <span className={HISTORY_BADGE_CLASS[item.status ?? ''] || 'sc-badge'}>
                {statusLabels[item.status ?? ''] || statusLabels.pending}
              </span>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="sc-card rf-history" aria-labelledby="rf-history-title">
      <h2 id="rf-history-title" className="rf-card-title rf-hhead">
        {t('referrals.history.title', 'Your referrals')}
      </h2>
      {body}
    </section>
  );
};

const Referrals = (): JSX.Element => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<ReferralCode | null>(null);
  const [stats, setStats] = useState<ReferralStats>(EMPTY_STATS);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  useEffect(() => {
    loadReferralData();
  }, []);

  const loadReferralData = async (): Promise<void> => {
    setLoading(true);
    setError(null);

    const [codeResult, statsResult] = await Promise.allSettled([
      referralService.getReferralCode(),
      referralService.getReferralStats(),
    ]);

    if (codeResult.status === 'fulfilled') {
      setReferralCode(codeResult.value as ReferralCode);
    } else {
      console.error('Failed to get referral code:', codeResult.reason);
      setError(t('referrals.loadError', 'Could not load your referral link. Refresh the page to try again.'));
    }

    if (statsResult.status === 'fulfilled') {
      const apiStats = (statsResult.value?.stats || statsResult.value || {}) as Partial<ReferralStats>;
      setStats({ ...EMPTY_STATS, ...apiStats });
    } else {
      console.error('Failed to get referral stats:', statsResult.reason);
    }

    setLoading(false);
  };

  const referralLink = referralCode?.code
    ? `${window.location.origin}?ref=${referralCode.code}`
    : '';

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(referralLink);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
      notifications.show({
        title: t('referrals.copiedTitle', 'Link copied'),
        message: t('referrals.copiedMessage', 'Paste it anywhere to invite people.'),
        color: 'green',
      });
    } catch (err) {
      console.error('Failed to copy referral link:', err);
      notifications.show({
        title: t('referrals.copyErrorTitle', 'Could not copy'),
        message: t('referrals.copyErrorMessage', 'Select the link and copy it manually.'),
        color: 'red',
      });
    }
  };

  const handleShare = async (): Promise<void> => {
    try {
      await navigator.share({ title: 'Sidecar', url: referralLink });
    } catch (err) {
      // User cancelled the share sheet
      console.error('Share failed:', err);
    }
  };

  if (loading) {
    return (
      <Container size="sm" py="xl">
        <Group justify="center" py="xl">
          <Loader size="md" />
        </Group>
      </Container>
    );
  }

  const statTiles = [
    { label: t('referrals.totalReferrals', 'Total referrals'), value: stats.totalReferrals },
    { label: t('referrals.pendingRewards', 'Pending rewards'), value: stats.pendingReferrals },
    { label: t('referrals.freeMonthsEarned', 'Free months earned'), value: stats.freeMonthsEarned },
    { label: t('referrals.creditAvailable', 'Credit available'), value: stats.freeMonthsRemaining },
  ];

  const steps = [
    {
      title: t('referrals.steps.share.title', 'Share your link'),
      body: t('referrals.steps.share.body', 'Send it to a friend or post it on your profiles.'),
    },
    {
      title: t('referrals.steps.subscribe.title', 'They subscribe'),
      body: t('referrals.steps.subscribe.body', 'They sign up and finish their first paid billing cycle.'),
    },
    {
      title: t('referrals.steps.reward.title', 'You get free time'),
      body: t('referrals.steps.reward.body', '1 free month for a monthly plan, 1 free year for an annual one.'),
    },
  ];

  return (
    <Container size={1200} px={0}>
      <div className="rf-page">
        <header>
          <h1 className="rf-title">{t('referrals.title', 'Referral Program')}</h1>
          <p className="rf-lede">
            {t('referrals.subtitle', 'Invite people to Sidecar and earn free months on your plan.')}
          </p>
        </header>

        {error && (
          <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
            {error}
          </Alert>
        )}

        <section className="sc-card rf-share" aria-labelledby="rf-link-title">
          <h2 id="rf-link-title" className="rf-card-title">{t('referrals.yourLink', 'Your referral link')}</h2>
          <div className="rf-share-row">
            <input
              className="rf-link"
              value={referralLink}
              readOnly
              aria-labelledby="rf-link-title"
              onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.target.select()}
            />
            <Button
              leftSection={isCopied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              onClick={handleCopy}
              disabled={!referralLink}
            >
              {isCopied ? t('referrals.copied', 'Copied') : t('referrals.copyLink', 'Copy link')}
            </Button>
            {typeof navigator.share === 'function' && referralLink && (
              <Button variant="default" leftSection={<IconShare size={16} />} onClick={handleShare}>
                {t('referrals.share', 'Share')}
              </Button>
            )}
          </div>
        </section>

        <section aria-labelledby="rf-status-title">
          <h2 id="rf-status-title" className="sc-sr-only">{t('referrals.status', 'Status')}</h2>
          <div className="rf-stats">
            {statTiles.map((tile) => (
              <div key={tile.label} className="sc-stat">
                <div className="sc-stat-label">{tile.label}</div>
                <div className="sc-stat-value">{tile.value}</div>
              </div>
            ))}
          </div>
          {stats.totalReferrals === 0 && (
            <p className="rf-muted" style={{ marginTop: 12 }}>
              {t('referrals.empty', 'No referrals yet. Share your link to get started.')}
            </p>
          )}
          {stats.freeMonthsRemaining > 0 && (
            <p className="rf-muted" style={{ marginTop: 12 }}>
              {t('referrals.creditsAvailable', '{{count}} free month(s) of credit available on your account.', {
                count: stats.freeMonthsRemaining,
              })}
            </p>
          )}
        </section>

        <ReferralHistory />

        <section className="sc-card" aria-labelledby="rf-how-title" style={{ padding: 20 }}>
          <Stack gap={16}>
            <h2 id="rf-how-title" className="rf-card-title">{t('referrals.howItWorks', 'How it works')}</h2>
            <ol className="rf-steps">
              {steps.map((step, index) => (
                <li key={step.title} className="rf-step">
                  <span className="rf-step-num" aria-hidden="true">{index + 1}</span>
                  <div>
                    <p className="rf-step-title">{step.title}</p>
                    <p className="rf-muted">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="rf-muted">
              {t(
                'referrals.explanation',
                'When someone signs up with your link and completes their first paid billing cycle, you get 1 free month (if they pay monthly) or 1 free year (if they pay annually), added as account credit. You can earn up to 12 free months per year.'
              )}
            </p>
          </Stack>
        </section>
      </div>
    </Container>
  );
};

export default Referrals;
