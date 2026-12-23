import React, { useEffect, useState } from 'react';
import { Accordion, Alert, Button, Container, Text } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import billingService from '../services/billingService';
import analyticsService from '../services/analyticsService';
import {
  ANNUAL_SAVINGS_PERCENT,
  FREE_LIMITS,
  GUARANTEE_DAYS,
  PLAN_NAME,
  PRO_LIMITS,
  TRIAL_DAYS,
  getPlanValue,
  PlanType,
} from '../config/pricing';
import { getUpgradePrice, BillingPeriod, UpgradeSaleConfig } from '../utils/upgradePricing';
import { UPGRADE_BENEFITS } from '../components/UpgradeModal';
import './Upgrade.css';

/** A comparison cell: text, or true/false for included / not included. */
type CellContent = string | boolean;

interface ComparisonRow {
  label: string;
  free: CellContent;
  pro: CellContent;
}

interface FaqItem {
  q: string;
  a: string;
}

interface LoadingState {
  checkout: boolean;
  portal: boolean;
}

interface UpgradeSubscription {
  plan?: unknown;
  status?: unknown;
}

interface UpgradeSaleState extends UpgradeSaleConfig {
  name?: string;
}

export interface CellValueProps {
  value: CellContent;
}

function getFreeFeatures(t: TFunction): string[] {
  return [
    t('upgrade.free.scheduledPosts', { defaultValue: '{{count}} scheduled posts in your queue', count: FREE_LIMITS.scheduledPosts }),
    t('upgrade.free.aiPosts', { defaultValue: '{{count}} AI post ideas a month', count: FREE_LIMITS.aiPostsPerMonth }),
    t('upgrade.free.analyses', { defaultValue: '{{count}} AI analyses a month', count: FREE_LIMITS.analysesPerMonth }),
    t('upgrade.free.history', { defaultValue: '30 days of analytics history' }),
  ];
}

// Row-aligned comparison so the buyer sees the free ceiling next to what Pro removes
function getComparisonRows(t: TFunction): ComparisonRow[] {
  const unlimited = t('upgrade.compare.unlimited', { defaultValue: 'Unlimited' });
  const perMonth = (count: number): string => t('upgrade.compare.perMonth', { defaultValue: '{{count}} per month', count });
  return [
    {
      label: t('upgrade.compare.scheduledPosts', { defaultValue: 'Scheduled posts' }),
      free: t('upgrade.compare.scheduledPostsFree', { defaultValue: '{{count}} posts queued at a time', count: FREE_LIMITS.scheduledPosts }),
      pro: unlimited,
    },
    {
      label: t('upgrade.compare.aiPosts', { defaultValue: 'AI post ideas' }),
      free: perMonth(FREE_LIMITS.aiPostsPerMonth),
      pro: perMonth(PRO_LIMITS.aiPostsPerMonth),
    },
    {
      label: t('upgrade.compare.analyses', { defaultValue: 'AI performance analyses' }),
      free: perMonth(FREE_LIMITS.analysesPerMonth),
      pro: perMonth(PRO_LIMITS.analysesPerMonth),
    },
    {
      label: t('upgrade.compare.accounts', { defaultValue: 'Connected accounts' }),
      free: t('upgrade.compare.accountsFree', { defaultValue: '1 per platform' }),
      pro: t('upgrade.compare.accountsPro', { defaultValue: '3 per platform' }),
    },
    {
      label: t('upgrade.compare.history', { defaultValue: 'Analytics history' }),
      free: t('upgrade.compare.historyFree', { defaultValue: '30 days' }),
      pro: unlimited,
    },
    {
      label: t('upgrade.compare.mediaLibrary', { defaultValue: 'Media library' }),
      free: t('upgrade.compare.mediaLibraryFree', { defaultValue: '{{count}} items', count: FREE_LIMITS.mediaItems }),
      pro: unlimited,
    },
    {
      label: t('upgrade.compare.linkInBioPages', { defaultValue: 'Link in Bio pages' }),
      free: t('upgrade.compare.linkInBioPagesFree', {
        defaultValue: '{{pages}} page, {{links}} links',
        pages: FREE_LIMITS.linkInBioPages,
        links: FREE_LIMITS.linksPerPage,
      }),
      pro: t('upgrade.compare.linkInBioPagesPro', {
        defaultValue: '{{pages}} pages, {{links}} links each',
        pages: PRO_LIMITS.linkInBioPages,
        links: PRO_LIMITS.linksPerPage,
      }),
    },
    {
      label: t('upgrade.compare.linkInBioThemes', { defaultValue: 'Link in Bio themes' }),
      free: t('upgrade.compare.linkInBioThemesFree', { defaultValue: '4 basic' }),
      pro: t('upgrade.compare.linkInBioThemesPro', { defaultValue: '16+ premium, custom colors' }),
    },
    {
      label: t('upgrade.compare.badge', { defaultValue: '"Powered by Sidecar" badge' }),
      free: t('upgrade.compare.badgeFree', { defaultValue: 'Shown' }),
      pro: false,
    },
    {
      label: t('upgrade.compare.prioritySupport', { defaultValue: 'Priority support' }),
      free: false,
      pro: true,
    },
  ];
}

function getFaq(t: TFunction): FaqItem[] {
  return [
    {
      q: t('upgrade.faq.trialQ', { defaultValue: 'How does the {{days}}-day trial work?', days: TRIAL_DAYS }),
      a: t('upgrade.faq.trialA', {
        defaultValue: 'You add a card at checkout and are not charged until the trial ends. Cancel before then and you pay nothing.',
      }),
    },
    {
      q: t('upgrade.faq.cancelQ', { defaultValue: 'What happens to my posts if I cancel?' }),
      a: t('upgrade.faq.cancelA', {
        defaultValue: 'Nothing is deleted. Your account drops back to the Free plan, so anything over the free limits pauses until you remove items or upgrade again.',
      }),
    },
    {
      q: t('upgrade.faq.switchQ', { defaultValue: 'Can I switch between monthly and annual?' }),
      a: t('upgrade.faq.switchA', { defaultValue: 'Yes. Use Manage billing at any time and Stripe prorates the difference.' }),
    },
    {
      q: t('upgrade.faq.refundQ', { defaultValue: 'Is there a refund policy?' }),
      a: t('upgrade.faq.refundA', {
        defaultValue: 'Yes. If Pro is not for you, ask within {{days}} days of your first charge for a full refund.',
        days: GUARANTEE_DAYS,
      }),
    },
  ];
}

function CellValue({ value }: CellValueProps): JSX.Element {
  const { t } = useTranslation();
  if (value === true) {
    return <span className="up-yes" aria-label={t('upgrade.compare.included', { defaultValue: 'Included' })}>✓</span>;
  }
  if (value === false) {
    return <span className="up-no" aria-label={t('upgrade.compare.notIncluded', { defaultValue: 'Not included' })}>—</span>;
  }
  return <>{value}</>;
}

export default function Upgrade(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [loading, setLoading] = useState<LoadingState>({ checkout: false, portal: false });
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [subscription, setSubscription] = useState<UpgradeSubscription | null | undefined>(null);
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>('monthly');
  const [saleConfig, setSaleConfig] = useState<UpgradeSaleState | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('status');
    if (s) setStatus(s);
    analyticsService.trackUpgradePageView?.();

    if (s === 'success') {
      const pendingPlan = sessionStorage.getItem('pending_purchase_plan');
      if (pendingPlan) {
        analyticsService.trackGoogleAdsPurchase(pendingPlan as PlanType, getPlanValue(pendingPlan));
        sessionStorage.removeItem('pending_purchase_plan');
      }
      navigate('/app/dashboard', { replace: true, state: { upgraded: true } });
      return;
    }

    if (s === 'cancelled') {
      analyticsService.trackCheckoutCancelled?.();
    }

    (async (): Promise<void> => {
      try {
        const [subData, configData] = await Promise.all([
          billingService.getStatus(),
          billingService.getSaleConfig(),
        ]);
        setSubscription(subData.subscription as UpgradeSubscription | null | undefined);
        setSaleConfig(configData as UpgradeSaleState);
      } catch (e) {
        console.error('Failed to fetch billing data:', e);
      }
    })();
  }, [navigate]);

  const handleCheckout = async (product: string, value?: number): Promise<void> => {
    setError('');
    setLoading((l: LoadingState) => ({ ...l, checkout: true }));
    try {
      sessionStorage.setItem('pending_purchase_plan', product);
      analyticsService.trackBeginCheckout(product as PlanType, value ?? getPlanValue(product));
      const { url } = await billingService.createCheckoutSession(product);
      // The backend always returns a url for hosted sessions
      window.location.href = url as string;
    } catch (e) {
      console.error('Checkout failed:', e);
      setError((e as Error).message || t('upgrade.errors.checkout', { defaultValue: 'Could not start checkout. Please try again.' }));
    } finally {
      setLoading((l: LoadingState) => ({ ...l, checkout: false }));
    }
  };

  const handlePortal = async (): Promise<void> => {
    setError('');
    setLoading((l: LoadingState) => ({ ...l, portal: true }));
    try {
      const { url } = await billingService.createPortalSession();
      // The backend always returns a url for hosted sessions
      window.location.href = url as string;
    } catch (e) {
      console.error('Billing portal failed:', e);
      setError((e as Error).message || t('upgrade.errors.portal', { defaultValue: 'Could not open billing portal. Please try again.' }));
    } finally {
      setLoading((l: LoadingState) => ({ ...l, portal: false }));
    }
  };

  const planLc = (subscription?.plan || '').toString().toLowerCase();
  const statusLc = (subscription?.status || '').toString().toLowerCase();
  const isActivePro = planLc.includes('professional') && ['active', 'trialing', 'past_due'].includes(statusLc);

  const isAnnual = billingPeriod === 'annual';
  const isSale = Boolean(saleConfig?.isActive);
  // During a sale the promo product is charged, with no free trial
  const { price, listPrice, monthlyEquivalent, product, hasTrial } = getUpgradePrice(billingPeriod, saleConfig);
  const freeFeatures = getFreeFeatures(t);
  const comparisonRows = getComparisonRows(t);
  const faq = getFaq(t);
  const currentPlanLabel = t('upgrade.currentPlan', { defaultValue: 'Current plan' });

  return (
    <Container size={1200} px={0}>
      <div className="up-page">
        <header>
          <h1 className="up-title">{t('upgrade.title', { defaultValue: 'Go {{plan}}', plan: PLAN_NAME })}</h1>
          <p className="up-lede">
            {t('upgrade.lede', {
              defaultValue: 'Free caps you at {{posts}} queued posts and {{aiPosts}} AI ideas a month. {{plan}} removes the caps and adds analytics that tell you what to post next.',
              posts: FREE_LIMITS.scheduledPosts,
              aiPosts: FREE_LIMITS.aiPostsPerMonth,
              plan: PLAN_NAME,
            })}
          </p>
        </header>

        {status === 'cancelled' && (
          <Alert color="yellow" title={t('upgrade.cancelled.title', { defaultValue: 'Checkout canceled' })} variant="light">
            {t('upgrade.cancelled.message', { defaultValue: 'No charge was made. You can start your trial whenever you are ready.' })}
          </Alert>
        )}
        {isActivePro && (
          <Alert color="green" title={t('upgrade.active.title', { defaultValue: '{{plan}} active', plan: PLAN_NAME })} variant="light">
            {t('upgrade.active.message', { defaultValue: 'You already have full access. Use Manage billing below to change or cancel your plan.' })}
          </Alert>
        )}

        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div className="sc-seg" role="group" aria-label={t('upgrade.billingPeriod.label', { defaultValue: 'Billing period' })}>
            <button type="button" aria-pressed={!isAnnual} onClick={() => setBillingPeriod('monthly')}>
              {t('upgrade.billingPeriod.monthly', { defaultValue: 'Monthly' })}
            </button>
            <button type="button" aria-pressed={isAnnual} onClick={() => setBillingPeriod('annual')}>
              {t('upgrade.billingPeriod.yearly', { defaultValue: 'Yearly, save {{percent}}%', percent: ANNUAL_SAVINGS_PERCENT })}
            </button>
          </div>
        </div>

        <div className="up-plans">
          <div className="sc-plan">
            <span className="sc-label">{t('upgrade.free.label', { defaultValue: 'Free' })}</span>
            <div className="sc-plan-price">
              <span>$0</span> <small>{t('upgrade.perMonth', { defaultValue: '/ month' })}</small>
            </div>
            <ul>
              {freeFeatures.map((item) => <li key={item}>{item}</li>)}
            </ul>
            {!isActivePro && (
              <div className="up-plan-cta">
                <span className="sc-btn" aria-disabled="true" style={{ cursor: 'default' }}>{currentPlanLabel}</span>
              </div>
            )}
          </div>

          <div className="sc-plan is-featured" data-testid="pro-plan-card">
            <div className="up-plan-head">
              <span className="sc-label">{PLAN_NAME}</span>
              <span className="sc-badge sc-badge-plain sc-badge-accent">
                {isSale && !hasTrial
                  ? (saleConfig?.name || t('upgrade.saleBadge', { defaultValue: 'Sale' }))
                  : t('upgrade.trialBadge', { defaultValue: '{{days}}-day free trial', days: TRIAL_DAYS })}
              </span>
            </div>
            <div className="sc-plan-price">
              {listPrice && <span className="up-strike">${listPrice}</span>}
              <span>${price}</span> <small>{isAnnual ? t('upgrade.perYear', { defaultValue: '/ year' }) : t('upgrade.perMonth', { defaultValue: '/ month' })}</small>
            </div>
            <p className="up-plan-sub">
              {isAnnual
                ? t('upgrade.billedYearly', { defaultValue: '{{amount}} a month, billed yearly', amount: `$${monthlyEquivalent}` })
                : t('upgrade.billedMonthly', { defaultValue: 'Billed monthly' })}
            </p>
            <ul>
              {UPGRADE_BENEFITS.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <div className="up-plan-cta">
              <Button
                size="md"
                onClick={() => handleCheckout(product, price)}
                loading={loading.checkout}
                disabled={isActivePro}
                fullWidth
              >
                {isActivePro
                  ? currentPlanLabel
                  : hasTrial
                    ? t('upgrade.cta.trial', { defaultValue: 'Start {{days}}-day free trial', days: TRIAL_DAYS })
                    : t('upgrade.cta.sale', { defaultValue: 'Get {{plan}} for {{price}}', plan: PLAN_NAME, price: `$${price}` })}
              </Button>
              {error && (
                <Alert color="red" icon={<IconAlertCircle size={16} />} variant="light" py="xs">
                  {error}
                </Alert>
              )}
              <p className="up-fine">
                {hasTrial
                  ? t('upgrade.fine.trial', { defaultValue: 'Card required, not charged for {{days}} days. Cancel anytime.', days: TRIAL_DAYS })
                  : t('upgrade.fine.sale', { defaultValue: 'Sale price, charged today. No free trial on sale pricing. Cancel anytime.' })}
              </p>
            </div>
          </div>
        </div>

        <p className="up-guarantee">
          {t('upgrade.guarantee', { defaultValue: '{{days}}-day money-back guarantee · Cancel anytime', days: GUARANTEE_DAYS })}
        </p>

        <section className="sc-card up-compare" aria-labelledby="up-compare-title">
          <div className="up-compare-head">
            <h2 id="up-compare-title" className="up-section-title">{t('upgrade.compare.title', { defaultValue: 'Compare plans' })}</h2>
          </div>
          <div className="up-row up-row-head">
            <span><span className="sc-sr-only">{t('upgrade.compare.feature', { defaultValue: 'Feature' })}</span></span>
            <span>{t('upgrade.free.label', { defaultValue: 'Free' })}</span>
            <span>{PLAN_NAME}</span>
          </div>
          {comparisonRows.map((row) => (
            <div className="up-row" key={row.label}>
              <span>{row.label}</span>
              <span><CellValue value={row.free} /></span>
              <span className="is-pro"><CellValue value={row.pro} /></span>
            </div>
          ))}
        </section>

        <section className="sc-card" aria-labelledby="up-faq-title" style={{ padding: 0 }}>
          <div className="up-compare-head">
            <h2 id="up-faq-title" className="up-section-title">{t('upgrade.faq.title', { defaultValue: 'Questions' })}</h2>
          </div>
          <Accordion>
            {faq.map((item) => (
              <Accordion.Item key={item.q} value={item.q}>
                <Accordion.Control>{item.q}</Accordion.Control>
                <Accordion.Panel><Text size="sm" c="dimmed">{item.a}</Text></Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        </section>

        {subscription && subscription.status !== 'inactive' && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Button variant="default" onClick={handlePortal} loading={loading.portal}>
              {t('upgrade.manageBilling', { defaultValue: 'Manage billing' })}
            </Button>
          </div>
        )}
      </div>
    </Container>
  );
}
